import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";

import type { DB } from "@karakeep/db";
import { bookmarkMetadata, bookmarks } from "@karakeep/db/schema";
import { limitConcurrency } from "@karakeep/shared/concurrency";
import type {
  ZMetadataSuggestions,
  ZUpdateBookmarkMetadataRequest,
} from "@karakeep/shared/types/bookmarkMetadata";
import { zMetadataSuggestionsSchema } from "@karakeep/shared/types/bookmarkMetadata";

import type { AuthedContext } from "../index";
import { triggerBookmarkEdited } from "../lib/bookmarkEvents";

type MetadataRow = typeof bookmarkMetadata.$inferSelect;
type AiColumn = "aiSuggestions" | "aiVersion" | "aiSuggestedAt";
type UserValues = Partial<
  Omit<MetadataRow, AiColumn | "bookmarkId" | "userId" | "modifiedAt">
>;

function toUserValues(
  input: ZUpdateBookmarkMetadataRequest,
  now: Date,
): UserValues {
  const values: UserValues = {};
  // Archiving keeps the stored status, so unarchiving brings it back.
  if (input.status !== undefined && input.status !== "archived") {
    values.status = input.status === "inbox" ? null : input.status;
  }
  if (input.resourceType !== undefined) {
    values.resourceType = input.resourceType;
  }
  if (input.subject !== undefined) {
    values.subject = input.subject || null;
  }
  if (input.application !== undefined) {
    values.application = input.application || null;
  }
  if (input.freshness !== undefined) {
    values.freshness = input.freshness;
  }
  if (input.verification !== undefined) {
    const unverified = input.verification === "unverified";
    values.verification = unverified ? null : input.verification;
    values.lastVerifiedAt = unverified ? null : now;
  }
  if (input.reviewDueAt !== undefined) {
    values.reviewDueAt = input.reviewDueAt;
  }
  if (input.markReviewed) {
    values.lastReviewedAt = now;
  }
  return values;
}

/**
 * Updates the caller's own bookmarks, all or none.
 *
 * Changing the archived flag is an edit of the bookmark, with the same effects
 * as in updateBookmark. Metadata alone isn't: it's private to the owner and in
 * neither the search index nor webhook payloads, so the bookmark's modifiedAt
 * (which public lists show) stays as it is and nothing is triggered.
 */
export async function updateBookmarkMetadata(
  ctx: AuthedContext,
  input: ZUpdateBookmarkMetadataRequest,
): Promise<void> {
  const bookmarkIds = [...new Set(input.bookmarkIds)];
  const now = new Date();
  const values = toUserValues(input, now);
  const archived =
    input.status === undefined ? undefined : input.status === "archived";

  const archiveChangedIds = await ctx.db.transaction(
    (tx) => {
      const owned = tx
        .select({
          id: bookmarks.id,
          userId: bookmarks.userId,
          archived: bookmarks.archived,
        })
        .from(bookmarks)
        .where(
          and(
            inArray(bookmarks.id, bookmarkIds),
            // The unary "+" keeps SQLite on the primary key instead of walking
            // all of the user's bookmarks.
            sql`+${bookmarks.userId} = ${ctx.user.id}`,
          ),
        )
        .all();
      if (owned.length !== bookmarkIds.length) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Bookmark not found",
        });
      }

      if (Object.keys(values).length > 0) {
        tx.insert(bookmarkMetadata)
          .values(
            owned.map((b) => ({
              ...values,
              bookmarkId: b.id,
              userId: b.userId,
              modifiedAt: now,
            })),
          )
          .onConflictDoUpdate({
            target: bookmarkMetadata.bookmarkId,
            set: {
              ...values,
              // A review settles a date that has passed, but not a new one.
              ...(input.markReviewed && input.reviewDueAt === undefined
                ? {
                    reviewDueAt: sql`CASE WHEN ${bookmarkMetadata.reviewDueAt} > ${sql.param(now, bookmarkMetadata.reviewDueAt)} THEN ${bookmarkMetadata.reviewDueAt} END`,
                  }
                : {}),
              modifiedAt: now,
            },
          })
          .run();
      }

      const changedIds =
        archived === undefined
          ? []
          : owned.filter((b) => b.archived !== archived).map((b) => b.id);
      if (changedIds.length > 0) {
        tx.update(bookmarks)
          .set({ archived, modifiedAt: now })
          .where(inArray(bookmarks.id, changedIds))
          .run();
      }
      return changedIds;
    },
    { behavior: "immediate" },
  );

  await Promise.all(
    limitConcurrency(
      archiveChangedIds.map(
        (id) => () => triggerBookmarkEdited(ctx, id, { archived }),
      ),
      10,
    ),
  );
}

/** The caller's distinct subjects, for autocomplete. */
export async function getMetadataSubjects(
  ctx: AuthedContext,
): Promise<string[]> {
  const rows = await ctx.db
    .selectDistinct({ subject: bookmarkMetadata.subject })
    .from(bookmarkMetadata)
    .where(
      and(
        eq(bookmarkMetadata.userId, ctx.user.id),
        isNotNull(bookmarkMetadata.subject),
        ne(bookmarkMetadata.subject, ""),
      ),
    )
    .orderBy(asc(sql`lower(${bookmarkMetadata.subject})`));
  return rows.flatMap((r) => r.subject ?? []);
}

/**
 * Stores what AI proposed for a bookmark, replacing its earlier proposal (null
 * removes it). It writes the AI columns only, so it can't change anything the
 * user chose; a suggestion becomes a value only through updateBookmarkMetadata.
 * Internal: for workers, never exposed to clients. Returns false when the
 * bookmark no longer exists.
 */
export async function saveAiSuggestions(
  db: DB,
  {
    bookmarkId,
    suggestions,
    version,
  }: {
    bookmarkId: string;
    suggestions: ZMetadataSuggestions | null;
    // Which prompt and model made them
    version: string;
  },
): Promise<boolean> {
  const ai: Pick<MetadataRow, AiColumn> = {
    aiSuggestions:
      suggestions &&
      JSON.stringify(zMetadataSuggestionsSchema.parse(suggestions)),
    aiVersion: version,
    aiSuggestedAt: new Date(),
  };
  return db.transaction(
    (tx) => {
      const bookmark = tx
        .select({ id: bookmarks.id, userId: bookmarks.userId })
        .from(bookmarks)
        .where(eq(bookmarks.id, bookmarkId))
        .get();
      if (!bookmark) {
        return false;
      }
      tx.insert(bookmarkMetadata)
        .values({ ...ai, bookmarkId: bookmark.id, userId: bookmark.userId })
        .onConflictDoUpdate({ target: bookmarkMetadata.bookmarkId, set: ai })
        .run();
      return true;
    },
    { behavior: "immediate" },
  );
}
