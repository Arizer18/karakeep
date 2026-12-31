import {
  and,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  not,
  notExists,
  or,
  SQL,
  sql,
} from "drizzle-orm";
import { TRPCError } from "@trpc/server";

import { ciContains, ciNotContains, sqlFalse } from "@karakeep/db";
import {
  bookmarkAssets,
  bookmarkLinks,
  bookmarkLists,
  bookmarkMetadata,
  bookmarks,
  bookmarksInLists,
  bookmarkTags,
  highlights,
  rssFeedImportsTable,
  rssFeedsTable,
  tagsOnBookmarks,
  visualCanvases,
  visualCanvasItems,
} from "@karakeep/db/schema";
import { parseSearchQuery } from "@karakeep/shared/searchQueryParser";
import {
  apiKeyScopesGrantScope,
  getApiKeyScope,
} from "@karakeep/shared/types/apiKeys";
import { Matcher } from "@karakeep/shared/types/search";
import { toAbsoluteDate } from "@karakeep/shared/utils/relativeDateUtils";

import { AuthedContext } from "..";
import {
  effectiveFreshnessSql,
  effectiveResourceTypeSql,
  effectiveStatusSql,
  effectiveVerificationSql,
  reviewDueCondition,
  statusCondition,
} from "./bookmarkMetadata";

const MAX_VISITED_LISTS = 30;

// Canvas membership is behind its own API key scope, so searching by it
// needs that scope too. Fails the whole query rather than dropping the term.
const CANVASES_READ_SCOPE = getApiKeyScope("canvases", "read");
const MISSING_CANVASES_SCOPE_MESSAGE = `API key is missing required scope: ${CANVASES_READ_SCOPE}`;

function lacksCanvasesScope(ctx: AuthedContext) {
  return (
    ctx.auth?.type === "apiKey" &&
    !apiKeyScopesGrantScope(ctx.auth.scopes, CANVASES_READ_SCOPE)
  );
}

function ensureCanReadCanvases(ctx: AuthedContext) {
  if (lacksCanvasesScope(ctx)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: MISSING_CANVASES_SCOPE_MESSAGE,
    });
  }
}

export function isMissingCanvasesScopeError(error: unknown) {
  return (
    error instanceof TRPCError &&
    error.code === "FORBIDDEN" &&
    error.message === MISSING_CANVASES_SCOPE_MESSAGE
  );
}

// Whether the matcher uses canvas terms, directly or through the smart lists
// it references with list:, followed like getBookmarksConditionForList does.
async function reachesCanvases(
  ctx: AuthedContext,
  matcher: Matcher,
  visitedListIds: Set<string>,
): Promise<boolean> {
  switch (matcher.type) {
    case "canvasName":
    case "onCanvas":
      return true;
    case "and":
    case "or":
      for (const m of matcher.matchers) {
        if (await reachesCanvases(ctx, m, visitedListIds)) {
          return true;
        }
      }
      return false;
    case "listName": {
      const lists = await ctx.db.query.bookmarkLists.findMany({
        columns: { id: true, query: true },
        where: and(
          eq(bookmarkLists.userId, ctx.user.id),
          eq(bookmarkLists.name, matcher.listName),
          eq(bookmarkLists.type, "smart"),
        ),
      });
      for (const list of lists) {
        if (
          visitedListIds.size >= MAX_VISITED_LISTS ||
          visitedListIds.has(list.id) ||
          !list.query
        ) {
          continue;
        }
        visitedListIds.add(list.id);
        const { matcher: nested } = parseSearchQuery(list.query);
        if (nested && (await reachesCanvases(ctx, nested, visitedListIds))) {
          return true;
        }
      }
      return false;
    }
    default:
      return false;
  }
}

// For saving a smart list: checks the query's terms, including those of the
// smart lists it references, without running it.
export async function ensureCanSaveSmartQuery(
  ctx: AuthedContext,
  query: string,
) {
  if (!lacksCanvasesScope(ctx)) {
    return;
  }
  const { matcher } = parseSearchQuery(query);
  if (matcher && (await reachesCanvases(ctx, matcher, new Set()))) {
    ensureCanReadCanvases(ctx);
  }
}

// SQLite caps expression depth at 1000 and a flat chain of N ANDs/ORs nests N
// deep, so combine conditions as a balanced tree (depth log2(N)) instead.
function combineBalanced(op: typeof and | typeof or, conditions: SQL[]): SQL {
  if (conditions.length === 0) {
    return sqlFalse();
  }
  if (conditions.length === 1) {
    return conditions[0];
  }
  const mid = Math.ceil(conditions.length / 2);
  return op(
    combineBalanced(op, conditions.slice(0, mid)),
    combineBalanced(op, conditions.slice(mid)),
  )!;
}

export interface BookmarkConditionOptions {
  // When true, the caller scans bookmarks in index order with a LIMIT (e.g.
  // paginated getBookmarks), so correlated EXISTS on positive tagName and
  // hasHighlights avoids materializing a LIST SUBQUERY + TEMP B-TREE sort.
  // Unpaginated callers (COUNT(*), getBookmarkIdsFromMatcher) leave this false
  // so SQLite can drive from selective tag/highlight indexes via IN.
  preferOrderedScan?: boolean;
}

// Builds a condition on the `bookmarks` table that matches the bookmarks
// selected by `matcher`. The condition doesn't scope by user, so it must be
// applied to a query that already filters on `bookmarks.userId`.
export async function getBookmarksConditionFromMatcher(
  ctx: AuthedContext,
  matcher: Matcher,
  visitedListIds = new Set<string>(),
  options: BookmarkConditionOptions = {},
): Promise<SQL> {
  const { db } = ctx;
  const userId = ctx.user.id;

  switch (matcher.type) {
    case "tagName": {
      // Resolve tag IDs up front to avoid joining bookmarkTags inside the
      // subquery and to short-circuit missing tags.
      const matchingTags = await db
        .select({ id: bookmarkTags.id })
        .from(bookmarkTags)
        .where(
          and(
            eq(bookmarkTags.userId, userId),
            // Case-insensitive match. It can't use the (userId, name) index
            // for the name part, but scanning a single user's tags is cheap.
            sql`lower(${bookmarkTags.name}) = lower(${matcher.tagName})`,
          ),
        );

      if (matchingTags.length === 0) {
        return matcher.inverse ? sql`true` : sqlFalse();
      }

      const tagIds = matchingTags.map((t) => t.id);
      const tagCondition =
        tagIds.length === 1
          ? eq(tagsOnBookmarks.tagId, tagIds[0])
          : inArray(tagsOnBookmarks.tagId, tagIds);

      if (matcher.inverse || options.preferOrderedScan) {
        const comp = matcher.inverse ? notExists : exists;
        return comp(
          db
            .select({ id: tagsOnBookmarks.bookmarkId })
            .from(tagsOnBookmarks)
            .where(
              and(eq(tagsOnBookmarks.bookmarkId, bookmarks.id), tagCondition),
            ),
        );
      }

      return inArray(
        bookmarks.id,
        db
          .select({ id: tagsOnBookmarks.bookmarkId })
          .from(tagsOnBookmarks)
          .where(tagCondition),
      );
    }
    case "tagged": {
      const comp = matcher.tagged ? exists : notExists;
      return comp(
        db
          .select()
          .from(tagsOnBookmarks)
          .where(eq(tagsOnBookmarks.bookmarkId, bookmarks.id)),
      );
    }
    case "listName": {
      // First, look up the list by name
      const lists = await db.query.bookmarkLists.findMany({
        where: and(
          eq(bookmarkLists.userId, userId),
          eq(bookmarkLists.name, matcher.listName),
        ),
      });

      if (lists.length === 0) {
        // No matching lists
        return sqlFalse();
      }

      // For negated manual lists, NOT EXISTS avoids materializing a LIST
      // SUBQUERY + Bloom filter while keeping positive manual list lookups on
      // IN so small manual lists don't scan all of the user's bookmarks.
      if (matcher.inverse && lists.every((l) => l.type === "manual")) {
        const listIds = lists.map((l) => l.id);
        const listCondition =
          listIds.length === 1
            ? eq(bookmarksInLists.listId, listIds[0])
            : inArray(bookmarksInLists.listId, listIds);
        return notExists(
          db
            .select({ id: bookmarksInLists.bookmarkId })
            .from(bookmarksInLists)
            .where(
              and(eq(bookmarksInLists.bookmarkId, bookmarks.id), listCondition),
            ),
        );
      }

      const conditions = await Promise.all(
        lists.map((list) =>
          getBookmarksConditionForList(ctx, list, visitedListIds, options),
        ),
      );
      const inLists = combineBalanced(or, conditions);
      // Smart list conditions can evaluate to NULL (e.g. LIKE on a NULL
      // column), so coalesce before negating.
      return matcher.inverse ? sql`NOT COALESCE(${inLists}, false)` : inLists;
    }
    case "inlist": {
      const comp = matcher.inList ? exists : notExists;
      return comp(
        db
          .select()
          .from(bookmarksInLists)
          .where(eq(bookmarksInLists.bookmarkId, bookmarks.id)),
      );
    }
    case "canvasName":
    case "onCanvas": {
      ensureCanReadCanvases(ctx);
      // Probes the canvas items of each bookmark through the bookmarkId
      // index, then the canvas by primary key to scope it to the caller.
      // Note items have no bookmarkId, so they never match.
      const onCanvas = db
        .select()
        .from(visualCanvasItems)
        .innerJoin(
          visualCanvases,
          eq(visualCanvasItems.canvasId, visualCanvases.id),
        )
        .where(
          and(
            eq(visualCanvasItems.bookmarkId, bookmarks.id),
            eq(visualCanvases.userId, userId),
            matcher.type === "canvasName"
              ? // Canvas names aren't unique: any canvas with the name counts.
                sql`lower(${visualCanvases.name}) = lower(${matcher.canvasName})`
              : undefined,
          ),
        );
      const negate =
        matcher.type === "canvasName" ? matcher.inverse : !matcher.onCanvas;
      return negate ? notExists(onCanvas) : exists(onCanvas);
    }
    case "rssFeedName": {
      const matchingFeeds = await db
        .select({ id: rssFeedsTable.id })
        .from(rssFeedsTable)
        .where(
          and(
            eq(rssFeedsTable.userId, userId),
            eq(rssFeedsTable.name, matcher.feedName),
          ),
        );

      if (matchingFeeds.length === 0) {
        return matcher.inverse ? sql`true` : sqlFalse();
      }

      const feedIds = matchingFeeds.map((f) => f.id);
      const feedCondition =
        feedIds.length === 1
          ? eq(rssFeedImportsTable.rssFeedId, feedIds[0])
          : inArray(rssFeedImportsTable.rssFeedId, feedIds);

      // Negated feeds use NOT EXISTS to avoid materializing a LIST SUBQUERY +
      // Bloom filter (and NULL bookmarkIds naturally fail the equality).
      // Positive feeds keep IN so small feeds don't scan all bookmarks.
      if (matcher.inverse) {
        return notExists(
          db
            .select({ id: rssFeedImportsTable.bookmarkId })
            .from(rssFeedImportsTable)
            .where(
              and(
                eq(rssFeedImportsTable.bookmarkId, bookmarks.id),
                feedCondition,
              ),
            ),
        );
      }

      return inArray(
        bookmarks.id,
        db
          .select({ id: rssFeedImportsTable.bookmarkId })
          .from(rssFeedImportsTable)
          .where(and(isNotNull(rssFeedImportsTable.bookmarkId), feedCondition)),
      );
    }
    case "archived": {
      return eq(bookmarks.archived, matcher.archived);
    }
    case "url": {
      const comp = matcher.inverse ? ciNotContains : ciContains;
      return or(
        exists(
          db
            .select()
            .from(bookmarkLinks)
            .where(
              and(
                eq(bookmarkLinks.id, bookmarks.id),
                comp(bookmarkLinks.url, matcher.url),
              ),
            ),
        ),
        exists(
          db
            .select()
            .from(bookmarkAssets)
            .where(
              and(
                eq(bookmarkAssets.id, bookmarks.id),
                // When a user is asking for a link, the inverse matcher should match only assets with URLs.
                isNotNull(bookmarkAssets.sourceUrl),
                comp(bookmarkAssets.sourceUrl, matcher.url),
              ),
            ),
        ),
      )!;
    }
    case "title": {
      const linkTitleMatches = exists(
        db
          .select()
          .from(bookmarkLinks)
          .where(
            and(
              eq(bookmarkLinks.id, bookmarks.id),
              ciContains(bookmarkLinks.title, matcher.title),
            ),
          ),
      );
      if (matcher.inverse) {
        return and(
          or(
            isNull(bookmarks.title),
            ciNotContains(bookmarks.title, matcher.title),
          ),
          not(linkTitleMatches),
        )!;
      }
      return or(ciContains(bookmarks.title, matcher.title), linkTitleMatches)!;
    }
    case "favourited": {
      return eq(bookmarks.favourited, matcher.favourited);
    }
    case "hasNotes": {
      return matcher.hasNotes
        ? and(isNotNull(bookmarks.note), ne(bookmarks.note, ""))!
        : or(isNull(bookmarks.note), eq(bookmarks.note, ""))!;
    }
    case "hasHighlights": {
      if (!matcher.hasHighlights || options.preferOrderedScan) {
        const comp = matcher.hasHighlights ? exists : notExists;
        return comp(
          db
            .select({ id: highlights.bookmarkId })
            .from(highlights)
            .where(
              and(
                eq(highlights.bookmarkId, bookmarks.id),
                eq(highlights.userId, userId),
              ),
            ),
        );
      }

      return inArray(
        bookmarks.id,
        db
          .select({ id: highlights.bookmarkId })
          .from(highlights)
          .where(eq(highlights.userId, userId)),
      );
    }
    case "dateAfter": {
      const comp = matcher.inverse ? lt : gte;
      return comp(bookmarks.createdAt, matcher.dateAfter);
    }
    case "dateBefore": {
      // `before:<date>` is inclusive of the whole day, so compare against
      // the start of the following day.
      const endOfDay = new Date(
        matcher.dateBefore.getTime() + 24 * 60 * 60 * 1000,
      );
      const comp = matcher.inverse ? gte : lt;
      return comp(bookmarks.createdAt, endOfDay);
    }
    case "age": {
      const comp = matcher.relativeDate.direction === "newer" ? gte : lt;
      return comp(bookmarks.createdAt, toAbsoluteDate(matcher.relativeDate));
    }
    case "type": {
      const comp = matcher.inverse ? ne : eq;
      return comp(bookmarks.type, matcher.typeName);
    }
    case "brokenLinks": {
      // Only applies to bookmarks of type LINK
      return exists(
        db
          .select()
          .from(bookmarkLinks)
          .where(
            and(
              eq(bookmarkLinks.id, bookmarks.id),
              matcher.brokenLinks
                ? or(
                    eq(bookmarkLinks.crawlStatus, "failure"),
                    lt(bookmarkLinks.crawlStatusCode, 200),
                    gt(bookmarkLinks.crawlStatusCode, 299),
                  )
                : and(
                    eq(bookmarkLinks.crawlStatus, "success"),
                    gte(bookmarkLinks.crawlStatusCode, 200),
                    lte(bookmarkLinks.crawlStatusCode, 299),
                  ),
            ),
          ),
      );
    }
    case "source": {
      return matcher.inverse
        ? or(ne(bookmarks.source, matcher.source), isNull(bookmarks.source))!
        : eq(bookmarks.source, matcher.source);
    }
    // The metadata terms match what the bookmark shows, so bookmarks without a
    // metadata row take part with their default values.
    case "resourceStatus": {
      if (matcher.status === "archived") {
        return eq(bookmarks.archived, !matcher.inverse);
      }
      return matcher.inverse
        ? ne(effectiveStatusSql, matcher.status)
        : statusCondition(userId, matcher.status, options);
    }
    case "resourceType": {
      // The type can be NULL, which a negated term has to match.
      return matcher.inverse
        ? sql`${effectiveResourceTypeSql} IS NOT ${matcher.resourceType}`
        : eq(effectiveResourceTypeSql, matcher.resourceType);
    }
    case "freshness": {
      const comp = matcher.inverse ? ne : eq;
      return comp(effectiveFreshnessSql, matcher.freshness);
    }
    case "verification": {
      const comp = matcher.inverse ? ne : eq;
      return comp(effectiveVerificationSql, matcher.verification);
    }
    case "subject": {
      const comp = matcher.inverse ? notExists : exists;
      return comp(
        db
          .select()
          .from(bookmarkMetadata)
          .where(
            and(
              eq(bookmarkMetadata.bookmarkId, bookmarks.id),
              // Case-insensitive like tagName
              sql`lower(${bookmarkMetadata.subject}) = lower(${matcher.subject})`,
            ),
          ),
      );
    }
    case "reviewDue": {
      const isDue = reviewDueCondition(userId);
      return matcher.reviewDue ? isDue : not(isDue);
    }
    case "and": {
      const conditions = await Promise.all(
        matcher.matchers.map((m) =>
          getBookmarksConditionFromMatcher(ctx, m, visitedListIds, options),
        ),
      );
      return combineBalanced(and, conditions);
    }
    case "or": {
      const conditions = await Promise.all(
        matcher.matchers.map((m) =>
          getBookmarksConditionFromMatcher(ctx, m, visitedListIds, options),
        ),
      );
      return combineBalanced(or, conditions);
    }
    default: {
      const _exhaustiveCheck: never = matcher;
      throw new Error("Unknown matcher type");
    }
  }
}

export async function getBookmarksConditionForList(
  ctx: AuthedContext,
  list: { id: string; type: "manual" | "smart"; query?: string | null },
  visitedListIds = new Set<string>(),
  options?: BookmarkConditionOptions,
): Promise<SQL> {
  if (list.type === "manual") {
    return inArray(
      bookmarks.id,
      ctx.db
        .select({ id: bookmarksInLists.bookmarkId })
        .from(bookmarksInLists)
        .where(eq(bookmarksInLists.listId, list.id)),
    );
  }

  if (visitedListIds.size >= MAX_VISITED_LISTS || visitedListIds.has(list.id)) {
    return sqlFalse();
  }

  if (!list.query) {
    throw new Error("Invalid smart list query");
  }

  const parsedQuery = parseSearchQuery(list.query);
  if (parsedQuery.result !== "full") {
    throw new Error("Invalid smart list query");
  }
  if (!parsedQuery.matcher) {
    return sqlFalse();
  }

  const newVisitedListIds = new Set(visitedListIds);
  newVisitedListIds.add(list.id);

  return await getBookmarksConditionFromMatcher(
    ctx,
    parsedQuery.matcher,
    newVisitedListIds,
    options,
  );
}
