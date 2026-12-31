import { z } from "zod";

import {
  zFreshnessSchema,
  zResourceStatusSchema,
  zResourceTypeSchema,
  zVerificationSchema,
} from "./bookmarkMetadata";
import { BookmarkTypes, zBookmarkSourceSchema } from "./bookmarks";

const zTagNameMatcher = z.object({
  type: z.literal("tagName"),
  tagName: z.string(),
  inverse: z.boolean(),
});

const zListNameMatcher = z.object({
  type: z.literal("listName"),
  listName: z.string(),
  inverse: z.boolean(),
});

// Matches bookmarks on any of the caller's canvases with this name
// (case-insensitive; canvas names aren't unique).
const zCanvasNameMatcher = z.object({
  type: z.literal("canvasName"),
  canvasName: z.string(),
  inverse: z.boolean(),
});

const zRssFeedNameMatcher = z.object({
  type: z.literal("rssFeedName"),
  feedName: z.string(),
  inverse: z.boolean(),
});

const zArchivedMatcher = z.object({
  type: z.literal("archived"),
  archived: z.boolean(),
});

const zUrlMatcher = z.object({
  type: z.literal("url"),
  url: z.string(),
  inverse: z.boolean(),
});

const zTitleMatcher = z.object({
  type: z.literal("title"),
  title: z.string(),
  inverse: z.boolean(),
});

const zFavouritedMatcher = z.object({
  type: z.literal("favourited"),
  favourited: z.boolean(),
});

const zDateAfterMatcher = z.object({
  type: z.literal("dateAfter"),
  dateAfter: z.date(),
  inverse: z.boolean(),
});

const zDateBeforeMatcher = z.object({
  type: z.literal("dateBefore"),
  dateBefore: z.date(),
  inverse: z.boolean(),
});

const zAgeMatcher = z.object({
  type: z.literal("age"),
  relativeDate: z.object({
    direction: z.enum(["newer", "older"]),
    amount: z.number(),
    unit: z.enum(["day", "week", "month", "year"]),
  }),
});

const zIsTaggedMatcher = z.object({
  type: z.literal("tagged"),
  tagged: z.boolean(),
});

const zIsInListMatcher = z.object({
  type: z.literal("inlist"),
  inList: z.boolean(),
});

const zIsOnCanvasMatcher = z.object({
  type: z.literal("onCanvas"),
  onCanvas: z.boolean(),
});

const zTypeMatcher = z.object({
  type: z.literal("type"),
  typeName: z.enum([
    BookmarkTypes.LINK,
    BookmarkTypes.TEXT,
    BookmarkTypes.ASSET,
  ]),
  inverse: z.boolean(),
});

const zBrokenLinksMatcher = z.object({
  type: z.literal("brokenLinks"),
  brokenLinks: z.boolean(),
});

const zHasNotesMatcher = z.object({
  type: z.literal("hasNotes"),
  hasNotes: z.boolean(),
});

const zHasHighlightsMatcher = z.object({
  type: z.literal("hasHighlights"),
  hasHighlights: z.boolean(),
});

const zSourceMatcher = z.object({
  type: z.literal("source"),
  source: zBookmarkSourceSchema,
  inverse: z.boolean(),
});

// These match what the bookmark shows its owner, including derived values.
const zResourceStatusMatcher = z.object({
  type: z.literal("resourceStatus"),
  status: zResourceStatusSchema,
  inverse: z.boolean(),
});

// Not to be confused with "type", which is link, text or asset.
const zResourceTypeMatcher = z.object({
  type: z.literal("resourceType"),
  resourceType: zResourceTypeSchema,
  inverse: z.boolean(),
});

const zFreshnessMatcher = z.object({
  type: z.literal("freshness"),
  freshness: zFreshnessSchema,
  inverse: z.boolean(),
});

const zVerificationMatcher = z.object({
  type: z.literal("verification"),
  verification: zVerificationSchema,
  inverse: z.boolean(),
});

const zSubjectMatcher = z.object({
  type: z.literal("subject"),
  subject: z.string(),
  inverse: z.boolean(),
});

const zReviewDueMatcher = z.object({
  type: z.literal("reviewDue"),
  reviewDue: z.boolean(),
});

const zNonRecursiveMatcher = z.union([
  zTagNameMatcher,
  zListNameMatcher,
  zArchivedMatcher,
  zUrlMatcher,
  zTitleMatcher,
  zFavouritedMatcher,
  zDateAfterMatcher,
  zDateBeforeMatcher,
  zAgeMatcher,
  zIsTaggedMatcher,
  zIsInListMatcher,
  zCanvasNameMatcher,
  zIsOnCanvasMatcher,
  zTypeMatcher,
  zRssFeedNameMatcher,
  zBrokenLinksMatcher,
  zHasNotesMatcher,
  zHasHighlightsMatcher,
  zSourceMatcher,
  zResourceStatusMatcher,
  zResourceTypeMatcher,
  zFreshnessMatcher,
  zVerificationMatcher,
  zSubjectMatcher,
  zReviewDueMatcher,
]);

type NonRecursiveMatcher = z.infer<typeof zNonRecursiveMatcher>;
export type Matcher =
  | NonRecursiveMatcher
  | { type: "and"; matchers: Matcher[] }
  | { type: "or"; matchers: Matcher[] };

export const zMatcherSchema: z.ZodType<Matcher> = z.lazy(() => {
  return z.discriminatedUnion("type", [
    zTagNameMatcher,
    zListNameMatcher,
    zArchivedMatcher,
    zUrlMatcher,
    zTitleMatcher,
    zFavouritedMatcher,
    zDateAfterMatcher,
    zDateBeforeMatcher,
    zAgeMatcher,
    zIsTaggedMatcher,
    zIsInListMatcher,
    zCanvasNameMatcher,
    zIsOnCanvasMatcher,
    zTypeMatcher,
    zRssFeedNameMatcher,
    zBrokenLinksMatcher,
    zHasNotesMatcher,
    zHasHighlightsMatcher,
    zSourceMatcher,
    zResourceStatusMatcher,
    zResourceTypeMatcher,
    zFreshnessMatcher,
    zVerificationMatcher,
    zSubjectMatcher,
    zReviewDueMatcher,
    z.object({
      type: z.literal("and"),
      matchers: z.array(zMatcherSchema),
    }),
    z.object({
      type: z.literal("or"),
      matchers: z.array(zMatcherSchema),
    }),
  ]);
});
