import type { SQL } from "drizzle-orm";
import { sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { z } from "zod";

import {
  bookmarkLinks,
  bookmarkMetadata,
  bookmarks,
} from "@karakeep/db/schema";
import type {
  ZBookmarkMetadata,
  ZFreshness,
  ZMetadataSuggestions,
  ZResourceStatus,
  ZResourceType,
  ZStoredResourceStatus,
  ZVerification,
} from "@karakeep/shared/types/bookmarkMetadata";
import {
  zFreshnessSchema,
  zMetadataSuggestionsSchema,
  zResourceTypeSchema,
  zStoredResourceStatusSchema,
  zVerificationSchema,
} from "@karakeep/shared/types/bookmarkMetadata";
import type { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import {
  defaultResourceType,
  RESOURCE_TYPE_RULES,
} from "@karakeep/shared/utils/resourceType";

// What a bookmark's metadata reads as. Each value exists twice: in JS for
// display (toBookmarkMetadata) and as SQL for filtering. Keep them in step;
// bookmarkMetadata.test.ts compares the two.

type MetadataRow = typeof bookmarkMetadata.$inferSelect;

// A crawl counts as failed by the same rule as `is:broken`.
function isBrokenLink(link: {
  crawlStatus: string | null;
  crawlStatusCode: number | null;
}) {
  return (
    link.crawlStatus === "failure" ||
    (link.crawlStatusCode !== null &&
      (link.crawlStatusCode < 200 || link.crawlStatusCode > 299))
  );
}

// Stored values can come from a newer or older version, so anything unknown
// reads as unset instead of failing the bookmark.
function parseOrNull<T>(schema: z.ZodType<T>, value: unknown): T | null {
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
}

function validDate(date: Date | null | undefined): Date | null {
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function parseSuggestions(
  json: string | null | undefined,
): ZMetadataSuggestions | null {
  if (!json) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  // Field by field, so one bad suggestion doesn't hide the others.
  const { resourceType, subject, application } =
    zMetadataSuggestionsSchema.shape;
  const values = raw as Record<string, unknown>;
  const suggestions = {
    resourceType: parseOrNull(resourceType, values.resourceType) ?? null,
    subject: parseOrNull(subject, values.subject) || null,
    application: parseOrNull(application, values.application) || null,
  };
  return Object.values(suggestions).some((v) => v !== null)
    ? suggestions
    : null;
}

export function toBookmarkMetadata({
  bookmark,
  link,
  row,
}: {
  bookmark: { type: BookmarkTypes; archived: boolean };
  link:
    | {
        url: string;
        crawlStatus: string | null;
        crawlStatusCode: number | null;
      }
    | null
    | undefined;
  row: MetadataRow | null | undefined;
}): ZBookmarkMetadata {
  const userType = parseOrNull(zResourceTypeSchema, row?.resourceType);
  const defaultType = defaultResourceType({
    type: bookmark.type,
    url: link?.url,
  });
  const userFreshness = parseOrNull(zFreshnessSchema, row?.freshness);
  const broken = !!link && isBrokenLink(link);

  return {
    status: bookmark.archived
      ? "archived"
      : (parseOrNull(zStoredResourceStatusSchema, row?.status) ?? "inbox"),
    resourceType: userType ?? defaultType,
    resourceTypeSource: userType ? "user" : defaultType ? "url" : null,
    subject: row?.subject || null,
    application: row?.application || null,
    freshness: userFreshness ?? (broken ? "broken" : "uncertain"),
    freshnessSource: userFreshness ? "user" : broken ? "crawl" : "default",
    verification:
      parseOrNull(zVerificationSchema, row?.verification) ?? "unverified",
    lastReviewedAt: validDate(row?.lastReviewedAt),
    lastVerifiedAt: validDate(row?.lastVerifiedAt),
    reviewDueAt: validDate(row?.reviewDueAt),
    suggestions: parseSuggestions(row?.aiSuggestions),
  };
}

// SQL. Everything below is correlated to a `bookmarks` table in the outer
// query that isn't aliased. It doesn't scope by user, so the outer query has to
// filter on `bookmarks.userId`.

// Always "table"."column": Drizzle drops the table name when it renders the
// fields of a single-table select, which would change what a subquery means.
const col = (column: SQLiteColumn) =>
  sql`${column.table}.${sql.identifier(column.name)}`;

// For constants from our own code, which would otherwise be hundreds of bound
// parameters.
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
const literals = (values: readonly string[]) =>
  sql.raw(`(${values.map(literal).join(", ")})`);
const anyGlob = (column: string, patterns: readonly string[]) =>
  `(${patterns.map((p) => `${column} GLOB ${literal(p)}`).join(" OR ")})`;

// The user's valid choice, or NULL.
function storedValue(column: SQLiteColumn, valid: readonly string[]): SQL {
  return sql`(SELECT ${col(column)} FROM ${bookmarkMetadata} WHERE ${col(bookmarkMetadata.bookmarkId)} = ${col(bookmarks.id)} AND ${col(column)} IN ${literals(valid)})`;
}

const RESOURCE_TYPE_CASE = sql.raw(
  `CASE ${RESOURCE_TYPE_RULES.map((rule) => {
    const conditions = [
      anyGlob("host", rule.hosts),
      ...(rule.paths ? [anyGlob("path", rule.paths)] : []),
      ...(rule.notPaths ? [`NOT ${anyGlob("path", rule.notPaths)}`] : []),
    ];
    const type = rule.type === null ? "NULL" : literal(rule.type);
    return `WHEN ${conditions.join(" AND ")} THEN ${type}`;
  }).join(" ")} END`,
);

// The steps of resourceTypeFromUrl(). MATERIALIZED keeps SQLite from
// substituting each step into the next, which would repeat the string work for
// every pattern.
const linkResourceTypeSql = sql`(
  WITH
    "u1" AS MATERIALIZED (
      SELECT replace(substr(lower(${col(bookmarkLinks.url)}), instr(${col(bookmarkLinks.url)}, '://') + 3), '#', '?') AS "s"
      FROM ${bookmarkLinks}
      WHERE ${col(bookmarkLinks.id)} = ${col(bookmarks.id)}
        AND (lower(${col(bookmarkLinks.url)}) GLOB 'http://*' OR lower(${col(bookmarkLinks.url)}) GLOB 'https://*')
    ),
    "u2" AS MATERIALIZED (
      SELECT substr("s", CASE WHEN "s" GLOB 'www.*' THEN 5 ELSE 1 END) || '?' AS "s" FROM "u1"
    ),
    "u3" AS MATERIALIZED (
      SELECT substr("s", 1, instr("s", '?') - 1) AS "s" FROM "u2"
    ),
    "u4" AS MATERIALIZED (
      SELECT substr("s", 1, instr("s" || '/', '/') - 1) AS "host", substr("s", instr("s" || '/', '/')) AS "path" FROM "u3"
    )
  SELECT ${RESOURCE_TYPE_CASE} FROM "u4"
)`;

/** The status shown. Never NULL. */
export const effectiveStatusSql = sql<ZResourceStatus>`(CASE WHEN ${col(bookmarks.archived)} THEN 'archived' ELSE COALESCE(${storedValue(bookmarkMetadata.status, zStoredResourceStatusSchema.options)}, 'inbox') END)`;

/** The type shown. NULL when there is none: negate with IS NOT. */
export const effectiveResourceTypeSql = sql<ZResourceType | null>`COALESCE(${storedValue(bookmarkMetadata.resourceType, zResourceTypeSchema.options)}, CASE ${col(bookmarks.type)} WHEN 'text' THEN 'note' WHEN 'link' THEN ${linkResourceTypeSql} END)`;

/** The freshness shown. Never NULL. */
export const effectiveFreshnessSql = sql<ZFreshness>`COALESCE(${storedValue(bookmarkMetadata.freshness, zFreshnessSchema.options)}, CASE WHEN EXISTS (SELECT 1 FROM ${bookmarkLinks} WHERE ${col(bookmarkLinks.id)} = ${col(bookmarks.id)} AND (${col(bookmarkLinks.crawlStatus)} = 'failure' OR ${col(bookmarkLinks.crawlStatusCode)} < 200 OR ${col(bookmarkLinks.crawlStatusCode)} > 299)) THEN 'broken' ELSE 'uncertain' END)`;

/** The verification shown. Never NULL. */
export const effectiveVerificationSql = sql<ZVerification>`COALESCE(${storedValue(bookmarkMetadata.verification, zVerificationSchema.options)}, 'unverified')`;

/**
 * Bookmarks shown with a status, in a form that can use indexes. Pass
 * `preferOrderedScan` for a paginated query, as in BookmarkConditionOptions:
 * it then probes per bookmark instead of starting from the status index.
 */
export function statusCondition(
  userId: string,
  status: ZResourceStatus,
  options: { preferOrderedScan?: boolean } = {},
): SQL {
  if (status === "archived") {
    return sql`${col(bookmarks.archived)} = 1`;
  }
  if (status === "inbox" || options.preferOrderedScan) {
    return sql`(${col(bookmarks.archived)} = 0 AND ${effectiveStatusSql} = ${status})`;
  }
  return sql`(${col(bookmarks.archived)} = 0 AND ${col(bookmarks.id)} IN (SELECT ${col(bookmarkMetadata.bookmarkId)} FROM ${bookmarkMetadata} WHERE ${col(bookmarkMetadata.userId)} = ${userId} AND ${col(bookmarkMetadata.status)} = ${status satisfies ZStoredResourceStatus}))`;
}

/**
 * Bookmarks whose review date has passed. Archived ones keep their date but
 * don't ask for a review.
 */
export function reviewDueCondition(userId: string, now = new Date()): SQL {
  return sql`(${col(bookmarks.archived)} = 0 AND ${col(bookmarks.id)} IN (SELECT ${col(bookmarkMetadata.bookmarkId)} FROM ${bookmarkMetadata} WHERE ${col(bookmarkMetadata.userId)} = ${userId} AND ${col(bookmarkMetadata.reviewDueAt)} <= ${sql.param(now, bookmarkMetadata.reviewDueAt)}))`;
}
