import { z } from "zod";

// Extra information about a bookmark. The bookmark stays the one record of the
// resource; everything here is optional and works without AI.

export const MAX_METADATA_SUBJECT_LENGTH = 60;
export const MAX_METADATA_APPLICATION_LENGTH = 500;
export const MAX_METADATA_BULK_UPDATE = 500;

// "inbox" and "archived" are derived: a bookmark without a status is in the
// inbox, and `bookmark.archived` is the only archive flag.
export const zStoredResourceStatusSchema = z.enum([
  "explore",
  "try",
  "active",
  "reference",
]);
export type ZStoredResourceStatus = z.infer<typeof zStoredResourceStatusSchema>;

export const zResourceStatusSchema = z.enum([
  "inbox",
  ...zStoredResourceStatusSchema.options,
  "archived",
]);
export type ZResourceStatus = z.infer<typeof zResourceStatusSchema>;

export const zResourceTypeSchema = z.enum([
  "repository",
  "tool",
  "documentation",
  "tutorial",
  "article",
  "paper",
  "video",
  "workflow",
  "idea",
  "inspiration",
  "note",
  "other",
]);
export type ZResourceType = z.infer<typeof zResourceTypeSchema>;

export const zFreshnessSchema = z.enum([
  "current",
  "uncertain",
  "outdated",
  "broken",
]);
export type ZFreshness = z.infer<typeof zFreshnessSchema>;

export const zVerificationSchema = z.enum(["unverified", "verified", "failed"]);
export type ZVerification = z.infer<typeof zVerificationSchema>;

const zSubjectSchema = z.string().trim().max(MAX_METADATA_SUBJECT_LENGTH);
const zApplicationSchema = z
  .string()
  .trim()
  .max(MAX_METADATA_APPLICATION_LENGTH);

// What AI proposed. Never shown or searched as if the user had chosen it.
export const zMetadataSuggestionsSchema = z.object({
  resourceType: zResourceTypeSchema.nullish(),
  subject: zSubjectSchema.nullish(),
  application: zApplicationSchema.nullish(),
});
export type ZMetadataSuggestions = z.infer<typeof zMetadataSuggestionsSchema>;

export const zBookmarkMetadataSchema = z.object({
  status: zResourceStatusSchema,
  // The user's type, or else the one that follows from the URL, if any.
  resourceType: zResourceTypeSchema.nullable(),
  resourceTypeSource: z.enum(["user", "url"]).nullable(),
  subject: z.string().nullable(),
  // What the user could use it for.
  application: z.string().nullable(),
  // The user's choice, or else "broken" if the last crawl failed, or else
  // "uncertain". Age never changes it.
  freshness: zFreshnessSchema,
  freshnessSource: z.enum(["user", "crawl", "default"]),
  verification: zVerificationSchema,
  lastReviewedAt: z.date().nullable(),
  lastVerifiedAt: z.date().nullable(),
  reviewDueAt: z.date().nullable(),
  suggestions: zMetadataSuggestionsSchema.nullable(),
});
export type ZBookmarkMetadata = z.infer<typeof zBookmarkMetadataSchema>;

// Fields left out stay as they are.
export const zUpdateBookmarkMetadataRequestSchema = z.object({
  bookmarkIds: z.array(z.string()).min(1).max(MAX_METADATA_BULK_UPDATE),
  // "archived" archives the bookmark; any other status also unarchives it.
  status: zResourceStatusSchema.optional(),
  // null goes back to the type that follows from the URL
  resourceType: zResourceTypeSchema.nullable().optional(),
  subject: zSubjectSchema.nullable().optional(),
  application: zApplicationSchema.nullable().optional(),
  // null goes back to automatic
  freshness: zFreshnessSchema.nullable().optional(),
  // "verified" and "failed" set lastVerifiedAt; "unverified" clears it.
  verification: zVerificationSchema.optional(),
  reviewDueAt: z.date().nullable().optional(),
  // Sets lastReviewedAt, and clears a review date that has passed.
  markReviewed: z.literal(true).optional(),
});
export type ZUpdateBookmarkMetadataRequest = z.infer<
  typeof zUpdateBookmarkMetadataRequestSchema
>;
