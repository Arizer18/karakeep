import { and, desc, eq, inArray, notExists, sql } from "drizzle-orm";

import {
  bookmarkAssets,
  bookmarkLinks,
  bookmarks,
  bookmarksInLists,
  bookmarkTags,
  bookmarkTexts,
  tagsOnBookmarks,
} from "@karakeep/db/schema";
import {
  extractSearchWords,
  scoreLexicalMatch,
  wordRarity,
} from "@karakeep/shared/utils/lexicalRank";

import type { AuthedContext } from "..";

export const MAX_MATCHES = 10;
// Matching reads and ranks this many bookmarks at most, newest first.
export const MAX_SCANNED_BOOKMARKS = 2000;
const MAX_FIELD_LENGTH = 1000;
const MAX_GOAL_WORDS = 40;

// Words that say someone has a goal rather than what it's about.
const GOAL_FILLER_WORDS = new Set(
  (
    "app automated best better build building create creating find get good " +
    "goal help idea improve learn like make making more need new plan " +
    "project resource small some start take thing tool use using want way without work"
  ).split(" "),
);

// From this many bookmarks on, a word that more than a third of them have
// isn't enough for a match, as it says little about any of them.
const MIN_BOOKMARKS_FOR_COMMON_WORDS = 10;
const COMMON_WORD_SHARE = 1 / 3;

export interface MatchableBookmark {
  id: string;
  titles: (string | null)[];
  tags: string[];
  // Descriptions, summaries, notes and the like.
  texts: (string | null)[];
}

export interface GoalMatch {
  id: string;
  // Words of the goal, spelled like in the goal.
  matchedWords: string[];
}

/** The meaningful words of a goal, mapped to how the goal spells them. */
function goalWords(goal: string): Map<string, string> {
  const words = new Map<string, string>();
  for (const token of goal.split(/\s+/)) {
    const [word] = extractSearchWords(token);
    if (word && !GOAL_FILLER_WORDS.has(word) && !words.has(word)) {
      words.set(
        word,
        token
          .toLowerCase()
          .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}+#]+$/gu, ""),
      );
    }
    if (words.size === MAX_GOAL_WORDS) {
      break;
    }
  }
  return words;
}

/**
 * The bookmarks sharing meaningful words with the goal, best first. It only
 * compares words, so a match means those words and nothing more. One word is
 * enough in a title or a tag, elsewhere it takes two.
 */
export function rankMatchesForGoal(
  goal: string,
  candidates: readonly MatchableBookmark[],
): GoalMatch[] {
  const spelling = goalWords(goal);
  const words = [...spelling.keys()];

  const found = candidates.map((candidate) => {
    const headline = [
      ...candidate.titles.map((text) => ({ text, weight: 3 })),
      ...candidate.tags.map((text) => ({ text, weight: 2 })),
    ];
    const fields = [...headline, ...candidate.texts.map((text) => ({ text }))];
    return { candidate, headline, fields, ...scoreLexicalMatch(words, fields) };
  });

  const counts = new Map<string, number>();
  for (const { matchedWords } of found) {
    for (const word of matchedWords) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  const isTelling = (word: string) =>
    candidates.length < MIN_BOOKMARKS_FOR_COMMON_WORDS ||
    counts.get(word)! <= candidates.length * COMMON_WORD_SHARE;
  const rarity = (word: string) =>
    wordRarity(counts.get(word)!, candidates.length);

  return found
    .flatMap(({ candidate, headline, fields, matchedWords }) => {
      const telling = matchedWords.filter(isTelling);
      if (
        telling.length < 2 &&
        scoreLexicalMatch(telling, headline).matchedWords.length === 0
      ) {
        return [];
      }
      return [
        {
          id: candidate.id,
          matchedWords: matchedWords.map((word) => spelling.get(word)!),
          score: scoreLexicalMatch(matchedWords, fields, rarity).score,
        },
      ];
    })
    .sort((a, b) => b.score - a.score)
    .map(({ id, matchedWords }) => ({ id, matchedWords }));
}

/**
 * Finds the caller's own bookmarks that aren't in the list yet and share words
 * with the goal. The caller has to be allowed to add bookmarks to the list.
 *
 * It reads the newest bookmarks from the database instead of asking the search
 * index, which needs every word to match and doesn't tell which ones did. That
 * is one bounded walk of bookmarks_userId_archived_lastSavedAt_id_idx plus the
 * tags of those bookmarks, whichever search engine is configured.
 */
export async function findBookmarksForGoal(
  ctx: AuthedContext,
  listId: string,
  goal: string,
) {
  if (goalWords(goal).size === 0) {
    return { matches: [], onlyRecent: false };
  }

  const excerpt = (
    column:
      | typeof bookmarks.summary
      | typeof bookmarks.note
      | typeof bookmarkLinks.description
      | typeof bookmarkTexts.text,
  ) => sql<string | null>`substr(${column}, 1, ${MAX_FIELD_LENGTH})`;

  const rows = await ctx.db
    .select({
      id: bookmarks.id,
      title: bookmarks.title,
      summary: excerpt(bookmarks.summary),
      note: excerpt(bookmarks.note),
      linkTitle: bookmarkLinks.title,
      url: bookmarkLinks.url,
      description: excerpt(bookmarkLinks.description),
      text: excerpt(bookmarkTexts.text),
      fileName: bookmarkAssets.fileName,
    })
    .from(bookmarks)
    .leftJoin(bookmarkLinks, eq(bookmarkLinks.id, bookmarks.id))
    .leftJoin(bookmarkTexts, eq(bookmarkTexts.id, bookmarks.id))
    .leftJoin(bookmarkAssets, eq(bookmarkAssets.id, bookmarks.id))
    .where(
      and(
        eq(bookmarks.userId, ctx.user.id),
        eq(bookmarks.archived, false),
        notExists(
          ctx.db
            .select({ id: bookmarksInLists.bookmarkId })
            .from(bookmarksInLists)
            .where(
              and(
                eq(bookmarksInLists.bookmarkId, bookmarks.id),
                eq(bookmarksInLists.listId, listId),
              ),
            ),
        ),
      ),
    )
    .orderBy(desc(bookmarks.createdAt), desc(bookmarks.id))
    .limit(MAX_SCANNED_BOOKMARKS + 1);
  const onlyRecent = rows.length > MAX_SCANNED_BOOKMARKS;
  const scanned = rows.slice(0, MAX_SCANNED_BOOKMARKS);

  const tags = new Map<string, string[]>();
  if (scanned.length > 0) {
    // One JSON parameter instead of one per bookmark.
    const ids = JSON.stringify(scanned.map((row) => row.id));
    for (const { bookmarkId, name } of await ctx.db
      .select({
        bookmarkId: tagsOnBookmarks.bookmarkId,
        name: bookmarkTags.name,
      })
      .from(tagsOnBookmarks)
      .innerJoin(bookmarkTags, eq(bookmarkTags.id, tagsOnBookmarks.tagId))
      .where(
        inArray(
          tagsOnBookmarks.bookmarkId,
          sql`(SELECT value FROM json_each(${ids}))`,
        ),
      )) {
      tags.set(bookmarkId, [...(tags.get(bookmarkId) ?? []), name]);
    }
  }

  const byId = new Map(scanned.map((row) => [row.id, row]));
  const matches = rankMatchesForGoal(
    goal,
    scanned.map((row) => ({
      id: row.id,
      titles: [row.title, row.linkTitle, row.fileName],
      tags: tags.get(row.id) ?? [],
      texts: [row.description, row.summary, row.note, row.text],
    })),
  )
    .slice(0, MAX_MATCHES)
    .map(({ id, matchedWords }) => {
      const row = byId.get(id)!;
      return {
        bookmarkId: id,
        title:
          row.title || row.linkTitle || row.fileName || row.text?.slice(0, 100),
        url: row.url,
        matchedWords,
      };
    });
  return { matches, onlyRecent };
}
