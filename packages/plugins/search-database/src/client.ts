import type { SQL } from "drizzle-orm";
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  notExists,
  or,
  sql,
} from "drizzle-orm";

import type { DB } from "@karakeep/db";
import type {
  FilterQuery,
  SearchIndexClient,
  SearchOptions,
  SearchResponse,
} from "@karakeep/shared/search";
import { ciContains, ciNotContains } from "@karakeep/db/helpers";
import {
  bookmarkAssets,
  bookmarkLinks,
  bookmarks,
  bookmarkTags,
  bookmarkTexts,
  tagsOnBookmarks,
} from "@karakeep/db/schema";
import logger from "@karakeep/shared/logger";
import {
  extractSearchWords,
  scoreLexicalMatch,
  wordRarity,
} from "@karakeep/shared/utils/lexicalRank";

const SEARCHED_COLUMNS = [
  bookmarks.title,
  bookmarks.note,
  bookmarks.summary,
  bookmarkLinks.title,
  bookmarkLinks.url,
  bookmarkLinks.description,
  bookmarkTexts.text,
  bookmarkAssets.fileName,
];

// Every term adds a condition to the query, so these keep a pasted wall of
// text within SQLite's expression depth and LIKE pattern limits.
export const MAX_TERMS = 20;
export const MAX_TERM_LENGTH = 200;

// Bounds of the ranked fallback (see rankedFallback): the words it looks for,
// the bookmarks it reads and ranks, and how much of a text bookmark it reads.
export const MAX_FALLBACK_WORDS = 12;
export const MAX_FALLBACK_CANDIDATES = 200;
const MAX_FALLBACK_TEXT_LENGTH = 10_000;
// One shared word says little, so a sentence about something the library
// doesn't have would still return whatever shares a common word with it.
const MIN_FALLBACK_MATCHED_WORDS = 2;

// A quoted phrase (closing quote optional) or a bare word, either one
// optionally prefixed with "-" to exclude it.
const TERM_REGEX = /(-?)"([^"]*)"?|(-?)(\S+)/g;

interface SearchTerm {
  text: string;
  exclude: boolean;
  phrase: boolean;
}

export function parseTerms(query: string): SearchTerm[] {
  const terms: SearchTerm[] = [];
  for (const match of query.matchAll(TERM_REGEX)) {
    const [, phraseMinus, phrase, wordMinus, word] = match;
    const text = (phrase ?? word ?? "").trim();
    if (text.length === 0) {
      continue;
    }
    terms.push({
      text: text.slice(0, MAX_TERM_LENGTH),
      exclude: (phraseMinus ?? wordMinus) === "-",
      phrase: phrase !== undefined,
    });
  }
  return terms;
}

function termCondition(
  db: DB,
  term: Pick<SearchTerm, "text" | "exclude">,
): SQL {
  // A subquery rather than a join, so bookmarks with several tags aren't
  // returned more than once.
  const matchingTags = db
    .select({ id: tagsOnBookmarks.tagId })
    .from(tagsOnBookmarks)
    .innerJoin(bookmarkTags, eq(bookmarkTags.id, tagsOnBookmarks.tagId))
    .where(
      and(
        eq(tagsOnBookmarks.bookmarkId, bookmarks.id),
        ciContains(bookmarkTags.name, term.text),
      ),
    );
  if (term.exclude) {
    return and(
      ...SEARCHED_COLUMNS.map((column) =>
        or(isNull(column), ciNotContains(column, term.text)),
      ),
      notExists(matchingTags),
    )!;
  }
  return or(
    ...SEARCHED_COLUMNS.map((column) => ciContains(column, term.text)),
    exists(matchingTags),
  )!;
}

// SQLite's LIKE only ignores the case of ASCII letters, so words with others
// are also looked up capitalized.
function caseVariants(word: string): string[] {
  const capitalized = word.replace(/^./u, (letter) => letter.toUpperCase());
  return /\P{ASCII}/u.test(word) && capitalized !== word
    ? [word, capitalized]
    : [word];
}

function filterCondition(filter: FilterQuery): SQL | null {
  switch (filter.type) {
    case "eq":
      return eq(bookmarks.id, filter.value);
    case "in":
      if (filter.values.length === 0) {
        return null;
      }
      // The ids go in as one JSON parameter, as there can be more of them than
      // the number of parameters SQLite allows in a query.
      return inArray(
        bookmarks.id,
        sql`(SELECT value FROM json_each(${JSON.stringify(filter.values)}))`,
      );
    default: {
      const exhaustiveCheck: never = filter;
      throw new Error(`Unhandled filter type: ${exhaustiveCheck}`);
    }
  }
}

// Searches the primary database directly, matching each query term against
// titles, URLs, link descriptions, notes, summaries, text bookmark bodies,
// asset file names and tag names.
// It's the fallback used when no dedicated search engine is configured, so
// there's no separate index to maintain.
//
// Every term has to match. When that finds nothing at all, a query of several
// words is answered with the bookmarks matching several of them instead.
export class DatabaseSearchIndexClient implements SearchIndexClient {
  readonly skipsIndexing = true;

  constructor(private db: DB) {}

  // The database is the index, so there's nothing to maintain.
  addDocuments(): Promise<void> {
    return Promise.resolve();
  }

  deleteDocuments(): Promise<void> {
    return Promise.resolve();
  }

  deleteUserDocuments(): Promise<void> {
    return Promise.resolve();
  }

  clearIndex(): Promise<void> {
    return Promise.resolve();
  }

  async search(options: SearchOptions): Promise<SearchResponse> {
    const startMs = Date.now();
    const allTerms = parseTerms(options.query);
    const terms = allTerms.slice(0, MAX_TERMS);
    if (allTerms.length > terms.length) {
      logger.debug(
        `[search-database] Ignoring terms beyond the limit userId=${options.userId} terms=${allTerms.length} maxTerms=${MAX_TERMS}`,
      );
    }

    const scope: SQL[] = [eq(bookmarks.userId, options.userId)];
    for (const filter of options.filter ?? []) {
      const condition = filterCondition(filter);
      if (!condition) {
        return { hits: [], processingTimeMs: Date.now() - startMs };
      }
      scope.push(condition);
    }
    const conditions = [
      ...scope,
      ...terms.map((term) => termCondition(this.db, term)),
    ];

    const order = options.sort?.[0]?.order === "asc" ? asc : desc;
    // Count each positive term at most once, even if both titles match.
    const titleMatches = terms
      .filter((term) => !term.exclude)
      .map(
        ({ text }) =>
          sql`CASE WHEN ${or(ciContains(bookmarks.title, text), ciContains(bookmarkLinks.title, text))} THEN 1 ELSE 0 END`,
      );
    const rank = options.rankByRelevance && titleMatches.length > 0;
    let query = this.db
      .select({
        id: bookmarks.id,
        score: (titleMatches.length ? sql.join(titleMatches, sql` + `) : sql`0`)
          .mapWith(Number)
          .as("score"),
      })
      .from(bookmarks)
      .leftJoin(bookmarkLinks, eq(bookmarkLinks.id, bookmarks.id))
      .leftJoin(bookmarkTexts, eq(bookmarkTexts.id, bookmarks.id))
      .leftJoin(bookmarkAssets, eq(bookmarkAssets.id, bookmarks.id))
      .where(and(...conditions))
      .orderBy(({ score }) => [
        ...(rank ? [desc(score)] : []),
        order(bookmarks.createdAt),
        order(bookmarks.id),
      ])
      .$dynamic();
    if (options.limit !== undefined) {
      query = query.limit(options.limit);
    }
    if (options.offset !== undefined) {
      query = query.offset(options.offset);
    }
    let rows = await query;

    // An empty page past the last result isn't an empty search.
    const mayFallBack =
      rows.length === 0 &&
      options.limit !== 0 &&
      (!options.offset || !(await this.matchesAny(conditions)));
    if (mayFallBack) {
      rows = await this.rankedFallback(options, scope, terms);
    }

    const processingTimeMs = Date.now() - startMs;
    logger.debug(
      `[search-database] Searched userId=${options.userId} terms=${terms.length} hits=${rows.length} processingTimeMs=${processingTimeMs}`,
    );
    return {
      hits: rows,
      processingTimeMs,
    };
  }

  private async matchesAny(conditions: SQL[]): Promise<boolean> {
    const rows = await this.db
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .leftJoin(bookmarkLinks, eq(bookmarkLinks.id, bookmarks.id))
      .leftJoin(bookmarkTexts, eq(bookmarkTexts.id, bookmarks.id))
      .leftJoin(bookmarkAssets, eq(bookmarkAssets.id, bookmarks.id))
      .where(and(...conditions))
      .limit(1);
    return rows.length > 0;
  }

  // Finds the bookmarks matching several words of a query that nothing matches
  // in full. Quoted phrases, exclusions and filters still have to hold.
  //
  // SQL goes over the user's bookmarks (twice, like two more searches) and
  // picks a bounded number of candidates by substring. Those are then ranked on
  // whole words here. Paging slices the same ranking, so it never repeats hits.
  private async rankedFallback(
    options: SearchOptions,
    scope: SQL[],
    terms: SearchTerm[],
  ): Promise<{ id: string; score: number }[]> {
    const isLoose = (term: SearchTerm) => !term.exclude && !term.phrase;
    const words = extractSearchWords(
      terms
        .filter(isLoose)
        .map((term) => term.text)
        .join(" "),
    ).slice(0, MAX_FALLBACK_WORDS);
    if (words.length < MIN_FALLBACK_MATCHED_WORDS) {
      return [];
    }

    const where = and(
      ...scope,
      ...terms
        .filter((term) => !isLoose(term))
        .map((term) => termCondition(this.db, term)),
    );
    const hasWord = words.map(
      (word) =>
        sql`CASE WHEN ${or(
          ...caseVariants(word).flatMap((text) => [
            ...SEARCHED_COLUMNS.map((column) => ciContains(column, text)),
            // Unlike the correlated subquery of termCondition, this one runs
            // once per word rather than once per bookmark and word.
            inArray(
              bookmarks.id,
              this.db
                .select({ id: tagsOnBookmarks.bookmarkId })
                .from(tagsOnBookmarks)
                .innerJoin(
                  bookmarkTags,
                  eq(bookmarkTags.id, tagsOnBookmarks.tagId),
                )
                .where(
                  and(
                    eq(bookmarkTags.userId, options.userId),
                    ciContains(bookmarkTags.name, text),
                  ),
                ),
            ),
          ]),
        )} THEN 1 ELSE 0 END`,
    );

    const [counts] = await this.db
      .select({
        total: count(),
        // One JSON array, as the number of columns isn't known statically.
        matching: sql`json_array(${sql.join(
          hasWord.map((matches) => sql`coalesce(sum(${matches}), 0)`),
          sql`, `,
        )})`.mapWith((value: string) => JSON.parse(value) as number[]),
      })
      .from(bookmarks)
      .leftJoin(bookmarkLinks, eq(bookmarkLinks.id, bookmarks.id))
      .leftJoin(bookmarkTexts, eq(bookmarkTexts.id, bookmarks.id))
      .leftJoin(bookmarkAssets, eq(bookmarkAssets.id, bookmarks.id))
      .where(where);
    const found = words.flatMap((word, i) => {
      const matching = counts!.matching[i]!;
      return matching > 0
        ? [
            {
              word,
              matches: hasWord[i]!,
              rarity: wordRarity(matching, counts!.total),
            },
          ]
        : [];
    });
    if (found.length < MIN_FALLBACK_MATCHED_WORDS) {
      return [];
    }

    const candidates = await this.db
      .select({
        id: bookmarks.id,
        createdAt: bookmarks.createdAt,
        title: bookmarks.title,
        note: bookmarks.note,
        summary: bookmarks.summary,
        linkTitle: bookmarkLinks.title,
        url: bookmarkLinks.url,
        description: bookmarkLinks.description,
        text: sql<
          string | null
        >`substr(${bookmarkTexts.text}, 1, ${MAX_FALLBACK_TEXT_LENGTH})`,
        fileName: bookmarkAssets.fileName,
      })
      .from(bookmarks)
      .leftJoin(bookmarkLinks, eq(bookmarkLinks.id, bookmarks.id))
      .leftJoin(bookmarkTexts, eq(bookmarkTexts.id, bookmarks.id))
      .leftJoin(bookmarkAssets, eq(bookmarkAssets.id, bookmarks.id))
      .where(
        and(
          where,
          sql`${sql.join(
            found.map(({ matches }) => matches),
            sql` + `,
          )} >= ${MIN_FALLBACK_MATCHED_WORDS}`,
        ),
      )
      .orderBy(
        desc(
          sql.join(
            found.map(({ matches, rarity }) => sql`${matches} * ${rarity}`),
            sql` + `,
          ),
        ),
        desc(bookmarks.createdAt),
        desc(bookmarks.id),
      )
      .limit(MAX_FALLBACK_CANDIDATES);
    if (candidates.length === 0) {
      return [];
    }

    const tags = new Map<string, string[]>();
    for (const { bookmarkId, name } of await this.db
      .select({
        bookmarkId: tagsOnBookmarks.bookmarkId,
        name: bookmarkTags.name,
      })
      .from(tagsOnBookmarks)
      .innerJoin(bookmarkTags, eq(bookmarkTags.id, tagsOnBookmarks.tagId))
      .where(
        inArray(
          tagsOnBookmarks.bookmarkId,
          candidates.map((candidate) => candidate.id),
        ),
      )) {
      tags.set(bookmarkId, [...(tags.get(bookmarkId) ?? []), name]);
    }

    const rarities = new Map(found.map(({ word, rarity }) => [word, rarity]));
    const direction = options.sort?.[0]?.order === "asc" ? 1 : -1;
    const offset = options.offset ?? 0;
    return candidates
      .map((candidate) => ({
        id: candidate.id,
        createdAt: candidate.createdAt.getTime(),
        ...scoreLexicalMatch(
          [...rarities.keys()],
          [
            { text: candidate.title, weight: 2 },
            { text: candidate.linkTitle, weight: 2 },
            { text: tags.get(candidate.id)?.join("\n"), weight: 2 },
            { text: candidate.note },
            { text: candidate.summary },
            // Without the scheme, or "http" would be in every link.
            { text: candidate.url?.replace(/^https?:\/\//i, "") },
            { text: candidate.description },
            { text: candidate.text },
            { text: candidate.fileName },
          ],
          (word) => rarities.get(word)!,
        ),
      }))
      .filter((hit) => hit.matchedWords.length >= MIN_FALLBACK_MATCHED_WORDS)
      .sort(
        (a, b) =>
          (options.rankByRelevance ? b.score - a.score : 0) ||
          direction * (a.createdAt - b.createdAt) ||
          direction * (a.id < b.id ? -1 : 1),
      )
      .slice(offset, offset + (options.limit ?? MAX_FALLBACK_CANDIDATES))
      .map(({ id, score }) => ({ id, score }));
  }
}
