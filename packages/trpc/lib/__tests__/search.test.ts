import { and, desc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { getInMemoryDB } from "@karakeep/db/drizzle";
import {
  bookmarkAssets,
  bookmarkLinks,
  bookmarkLists,
  bookmarkMetadata,
  bookmarks,
  bookmarksInLists,
  bookmarkTags,
  bookmarkTexts,
  highlights,
  rssFeedImportsTable,
  rssFeedsTable,
  tagsOnBookmarks,
  users,
  visualCanvases,
  visualCanvasItems,
} from "@karakeep/db/schema";
import { parseSearchQuery } from "@karakeep/shared/searchQueryParser";
import {
  zFreshnessSchema,
  zResourceStatusSchema,
  zResourceTypeSchema,
  zVerificationSchema,
} from "@karakeep/shared/types/bookmarkMetadata";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import { Matcher } from "@karakeep/shared/types/search";

import { AuthedContext } from "../..";
import { SmartList } from "../../models/lists";
import { toBookmarkMetadata } from "../bookmarkMetadata";
import { getBookmarksConditionFromMatcher } from "../search";
import { getBookmarkIdsFromMatcher } from "../searchFilters";

let mockCtx: AuthedContext;
let testUserId: string;

beforeEach(async () => {
  const db = getInMemoryDB(true);
  testUserId = "test-user";

  await db.insert(users).values([
    {
      id: testUserId,
      name: "Test User",
      email: "test@example.com",
      role: "user",
    },
    {
      id: "other-user",
      name: "Other User",
      email: "other@example.com",
      role: "user",
    },
  ]);

  // Setup test data
  await db.insert(bookmarks).values([
    {
      id: "b1",
      type: BookmarkTypes.LINK,
      userId: testUserId,
      archived: false,
      favourited: false,
      createdAt: new Date("2024-01-01"),
      title: null,
      note: "A bookmark note",
    },
    {
      id: "b2",
      type: BookmarkTypes.LINK,
      userId: testUserId,
      archived: true,
      favourited: true,
      createdAt: new Date("2024-01-02T10:00:00Z"),
      title: "example domain page",
      note: "",
    },
    {
      id: "b3",
      type: BookmarkTypes.TEXT,
      userId: testUserId,
      archived: true,
      favourited: false,
      createdAt: new Date("2024-01-03"),
      title: "third bookmark",
    },
    {
      id: "b4",
      type: BookmarkTypes.LINK,
      userId: testUserId,
      archived: false,
      favourited: true,
      createdAt: new Date("2024-01-04"),
      title: "another example page",
    },
    {
      id: "b5",
      type: BookmarkTypes.TEXT,
      userId: testUserId,
      archived: false,
      favourited: false,
      createdAt: new Date("2024-01-05"),
      title: "fifth text",
    },
    {
      id: "b6",
      type: BookmarkTypes.ASSET,
      userId: testUserId,
      archived: true,
      favourited: false,
      createdAt: new Date("2024-01-06"),
      title: "example asset",
    },
    {
      id: "b7",
      type: BookmarkTypes.TEXT,
      userId: "other-user",
      archived: false,
      favourited: false,
      createdAt: new Date("2024-01-07"),
      title: "another user's bookmark",
      note: "Another user's note",
    },
  ]);

  await db.insert(bookmarkLinks).values([
    { id: "b1", url: "https://example.com/page1", title: "example link" },
    { id: "b2", url: "https://test.com/page2" },
    { id: "b4", url: "https://example.com/page3" },
  ]);

  await db.insert(bookmarkTexts).values([
    {
      id: "b3",
      text: "This is a test bookmark",
      sourceUrl: "https://example.com/page1",
    },
    {
      id: "b5",
      text: "Another text bookmark",
      sourceUrl: null,
    },
  ]);

  await db.insert(bookmarkAssets).values([
    {
      id: "b6",
      assetType: "image",
      fileName: "test.png",
      assetId: "asset-id",
      sourceUrl: "https://example.com/image.png",
    },
  ]);

  await db.insert(highlights).values([
    {
      id: "h1",
      bookmarkId: "b3",
      userId: testUserId,
      startOffset: 0,
      endOffset: 4,
      text: "This",
    },
    {
      id: "h2",
      bookmarkId: "b4",
      userId: "other-user",
      startOffset: 0,
      endOffset: 7,
      text: "Another",
    },
  ]);

  await db.insert(bookmarkTags).values([
    { id: "t1", userId: testUserId, name: "tag1" },
    { id: "t2", userId: testUserId, name: "tag2" },
    { id: "t3", userId: testUserId, name: "important" },
    { id: "t4", userId: testUserId, name: "work" },
  ]);

  await db.insert(tagsOnBookmarks).values([
    { bookmarkId: "b1", tagId: "t1", attachedBy: "ai" },
    { bookmarkId: "b2", tagId: "t2", attachedBy: "ai" },
    { bookmarkId: "b4", tagId: "t3", attachedBy: "human" },
    { bookmarkId: "b5", tagId: "t4", attachedBy: "human" },
    { bookmarkId: "b6", tagId: "t3", attachedBy: "ai" },
  ]);

  await db.insert(bookmarkLists).values([
    { id: "l1", userId: testUserId, name: "list1", icon: "🚀", type: "manual" },
    { id: "l2", userId: testUserId, name: "list2", icon: "🚀", type: "manual" },
    {
      id: "l3",
      userId: testUserId,
      name: "favorites",
      icon: "⭐",
      type: "manual",
    },
    { id: "l4", userId: testUserId, name: "work", icon: "💼", type: "manual" },
  ]);

  await db.insert(bookmarksInLists).values([
    { bookmarkId: "b1", listId: "l1" },
    { bookmarkId: "b2", listId: "l2" },
    { bookmarkId: "b4", listId: "l3" },
    { bookmarkId: "b5", listId: "l4" },
    { bookmarkId: "b6", listId: "l1" },
  ]);

  await db.insert(rssFeedsTable).values([
    { id: "f1", userId: testUserId, name: "feed1", url: "url1" },
    { id: "f2", userId: testUserId, name: "feed2", url: "url2" },
  ]);

  await db.insert(rssFeedImportsTable).values([
    {
      id: "imp1",
      entryId: "entry1",
      rssFeedId: "f1",
      bookmarkId: "b1",
    },
    {
      id: "imp2",
      entryId: "entry2",
      rssFeedId: "f2",
      bookmarkId: "b3",
    },
    {
      id: "imp3",
      entryId: "entry3",
      rssFeedId: "f1",
      bookmarkId: "b5",
    },
  ]);

  mockCtx = {
    db,
    user: {
      id: testUserId,
      name: "Test User",
      email: "test@example.com",
      role: "user",
    },
    auth: { type: "session" },
    req: {
      ip: "127.0.0.1",
    },
  };
});

describe("getBookmarkIdsFromMatcher", () => {
  it("includes archived favourites in both collections", async () => {
    const favourites = await getBookmarkIdsFromMatcher(mockCtx, undefined, {
      type: "favourites",
    });
    const archive = await getBookmarkIdsFromMatcher(mockCtx, undefined, {
      type: "archive",
    });
    expect(favourites.sort()).toEqual(["b2", "b4"]);
    expect(archive.sort()).toEqual(["b2", "b3", "b6"]);
  });

  it("uses the exact feed, even if another feed has the same name", async () => {
    await mockCtx.db.insert(rssFeedsTable).values({
      id: "f3",
      userId: testUserId,
      name: "feed1",
      url: "url3",
    });
    await mockCtx.db.insert(rssFeedImportsTable).values({
      entryId: "entry4",
      rssFeedId: "f3",
      bookmarkId: "b2",
    });

    const result = await getBookmarkIdsFromMatcher(mockCtx, undefined, {
      type: "feed",
      id: "f3",
    });
    expect(result).toEqual(["b2"]);
  });

  it("intersects the entire OR expression with the selected tag", async () => {
    const result = await getBookmarkIdsFromMatcher(
      mockCtx,
      {
        type: "or",
        matchers: [
          { type: "favourited", favourited: true },
          { type: "hasNotes", hasNotes: true },
        ],
      },
      { type: "tag", id: "t3" },
    );
    expect(result).toEqual(["b4"]);
  });

  it("should handle tagName matcher", async () => {
    const matcher: Matcher = {
      type: "tagName",
      tagName: "tag1",
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b1"]);
  });

  it("should match tagName case-insensitively", async () => {
    const matcher: Matcher = {
      type: "tagName",
      tagName: "TAG1",
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b1"]);
  });

  it("should match all case variants of a tagName", async () => {
    await mockCtx.db
      .insert(bookmarkTags)
      .values({ id: "t5", userId: testUserId, name: "TAG1" });
    await mockCtx.db
      .insert(tagsOnBookmarks)
      .values({ bookmarkId: "b2", tagId: "t5", attachedBy: "human" });

    const matcher: Matcher = {
      type: "tagName",
      tagName: "tag1",
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b1", "b2"]);
  });

  it("should exclude all case variants of a tagName with inverse=true", async () => {
    await mockCtx.db
      .insert(bookmarkTags)
      .values({ id: "t5", userId: testUserId, name: "TAG1" });
    await mockCtx.db
      .insert(tagsOnBookmarks)
      .values({ bookmarkId: "b2", tagId: "t5", attachedBy: "human" });

    const matcher: Matcher = {
      type: "tagName",
      tagName: "tag1",
      inverse: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b3", "b4", "b5", "b6"]);
  });

  it("should handle tagName matcher with inverse=true", async () => {
    const matcher: Matcher = {
      type: "tagName",
      tagName: "tag1",
      inverse: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b2", "b3", "b4", "b5", "b6"]);
  });

  it("should handle non-existent tagName matcher for both positive and inverse", async () => {
    await mockCtx.db
      .insert(bookmarkTags)
      .values({ id: "t-other", userId: "other-user", name: "missing-tag" });
    await mockCtx.db
      .insert(tagsOnBookmarks)
      .values({ bookmarkId: "b1", tagId: "t-other", attachedBy: "human" });

    expect(
      await getBookmarkIdsFromMatcher(mockCtx, {
        type: "tagName",
        tagName: "missing-tag",
        inverse: false,
      }),
    ).toEqual([]);

    expect(
      (
        await getBookmarkIdsFromMatcher(mockCtx, {
          type: "tagName",
          tagName: "missing-tag",
          inverse: true,
        })
      ).sort(),
    ).toEqual(["b1", "b2", "b3", "b4", "b5", "b6"]);
  });

  it("should handle listName matcher", async () => {
    const matcher: Matcher = {
      type: "listName",
      listName: "list1",
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b1", "b6"]);
  });

  it("should handle listName matcher with inverse=true", async () => {
    const matcher: Matcher = {
      type: "listName",
      listName: "list1",
      inverse: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b2", "b3", "b4", "b5"]);
  });

  it("should handle listName matcher when multiple lists share the same name", async () => {
    await mockCtx.db.insert(bookmarkLists).values({
      id: "l5",
      userId: testUserId,
      name: "list1",
      icon: "🚀",
      type: "manual",
    });
    await mockCtx.db.insert(bookmarksInLists).values({
      bookmarkId: "b2",
      listId: "l5",
    });

    const matcher: Matcher = {
      type: "listName",
      listName: "list1",
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b1", "b2", "b6"]);

    const scoped = await getBookmarkIdsFromMatcher(mockCtx, undefined, {
      type: "list",
      id: "l1",
    });
    expect(scoped.sort()).toEqual(["b1", "b6"]);
  });

  it("should handle inverse listName matcher when multiple lists share the same name", async () => {
    await mockCtx.db.insert(bookmarkLists).values({
      id: "l5",
      userId: testUserId,
      name: "list1",
      icon: "🚀",
      type: "manual",
    });
    await mockCtx.db.insert(bookmarksInLists).values({
      bookmarkId: "b2",
      listId: "l5",
    });

    const matcher: Matcher = {
      type: "listName",
      listName: "list1",
      inverse: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b3", "b4", "b5"]);
  });

  it("should return empty when inverse listName references a missing list", async () => {
    const matcher: Matcher = {
      type: "listName",
      listName: "does-not-exist",
      inverse: true,
    };

    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual([]);
  });

  it("should handle inverse listName matcher when manual and smart lists share a name", async () => {
    await mockCtx.db.insert(bookmarkLists).values({
      id: "l5",
      userId: testUserId,
      name: "list1",
      icon: "🚀",
      type: "smart",
      query: "title:page",
    });

    // list1 manual has b1, b6; list1 smart matches b2, b4.
    const result = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "listName",
      listName: "list1",
      inverse: true,
    });
    expect(result.sort()).toEqual(["b3", "b5"]);
  });

  it("should handle listName matcher referencing a smart list", async () => {
    await mockCtx.db.insert(bookmarkLists).values({
      id: "l5",
      userId: testUserId,
      name: "pages",
      icon: "🚀",
      type: "smart",
      query: "title:page",
    });

    const result = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "listName",
      listName: "pages",
      inverse: false,
    });
    expect(result.sort()).toEqual(["b2", "b4"]);

    const scoped = await getBookmarkIdsFromMatcher(mockCtx, undefined, {
      type: "list",
      id: "l5",
      includeArchived: false,
    });
    expect(scoped).toEqual(["b4"]);

    // b1 has a NULL title, which must still be excluded from the smart list
    // (and hence included in the inverse).
    const inverseResult = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "listName",
      listName: "pages",
      inverse: true,
    });
    expect(inverseResult.sort()).toEqual(["b1", "b3", "b5", "b6"]);
  });

  it("should handle a smart list that references itself", async () => {
    await mockCtx.db.insert(bookmarkLists).values({
      id: "l5",
      userId: testUserId,
      name: "loop",
      icon: "🚀",
      type: "smart",
      query: "list:loop or is:fav",
    });

    const result = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "listName",
      listName: "loop",
      inverse: false,
    });
    expect(result.sort()).toEqual(["b2", "b4"]);
  });

  it("should handle AND/OR matchers beyond SQLite's expression depth limit", async () => {
    const orResult = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "or",
      matchers: Array.from({ length: 2000 }, () => ({
        type: "favourited" as const,
        favourited: true,
      })),
    });
    expect(orResult.sort()).toEqual(["b2", "b4"]);

    const andResult = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "and",
      matchers: Array.from({ length: 2000 }, () => ({
        type: "archived" as const,
        archived: true,
      })),
    });
    expect(andResult.sort()).toEqual(["b2", "b3", "b6"]);
  });

  it("should handle archived matcher", async () => {
    const matcher: Matcher = { type: "archived", archived: true };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b2", "b3", "b6"]);
  });

  it("should handle archived matcher archived=false", async () => {
    const matcher: Matcher = { type: "archived", archived: false };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b1", "b4", "b5"]);
  });

  it("should handle favourited matcher", async () => {
    const matcher: Matcher = { type: "favourited", favourited: true };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b2", "b4"]);
  });

  it("should handle favourited matcher favourited=false", async () => {
    const matcher: Matcher = { type: "favourited", favourited: false };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b1", "b3", "b5", "b6"]);
  });

  it("should handle hasNotes matcher", async () => {
    const matcher: Matcher = { type: "hasNotes", hasNotes: true };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b1"]);
  });

  it("should handle hasNotes matcher with hasNotes=false", async () => {
    const matcher: Matcher = { type: "hasNotes", hasNotes: false };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b2", "b3", "b4", "b5", "b6"]);
  });

  it("should handle hasHighlights matcher for the current user", async () => {
    const matcher: Matcher = {
      type: "hasHighlights",
      hasHighlights: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b3"]);
  });

  it("should handle hasHighlights=false and ignore another user's highlights", async () => {
    const matcher: Matcher = {
      type: "hasHighlights",
      hasHighlights: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b1", "b2", "b4", "b5", "b6"]);
  });

  it("should not duplicate bookmarks with multiple highlights", async () => {
    await mockCtx.db.insert(highlights).values({
      id: "h3",
      bookmarkId: "b3",
      userId: testUserId,
      startOffset: 5,
      endOffset: 10,
      text: "is a",
    });

    const result = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "hasHighlights",
      hasHighlights: true,
    });
    expect(result).toEqual(["b3"]);
  });

  it("should handle url matcher", async () => {
    const matcher: Matcher = {
      type: "url",
      url: "example.com",
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b1", "b4", "b6"]);
  });

  it("should handle url matcher with inverse=true", async () => {
    const matcher: Matcher = {
      type: "url",
      url: "example.com",
      inverse: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    // Not that only bookmarks of type link are returned
    expect(result.sort()).toEqual(["b2"]);
  });

  it("should handle title matcher", async () => {
    const matcher: Matcher = {
      type: "title",
      title: "example",
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b1", "b2", "b4", "b6"]);
  });

  it("should handle title matcher with inverse=true", async () => {
    const matcher: Matcher = {
      type: "title",
      title: "example",
      inverse: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b3", "b5"]);
  });

  describe("LIKE special characters", () => {
    // For each special character, a value containing it and a decoy that only
    // matches if the character isn't escaped (or, for `\\`, is dropped).
    const cases = [
      { char: "_", literal: "Hello_World", decoy: "Hello-World" },
      { char: "%", literal: "100%25 rye", decoy: "100 and 25 rye" },
      { char: "\\", literal: "back\\slash", decoy: "backslash" },
    ];

    it.each(cases)(
      "should match $char literally in url matcher",
      async ({ literal, decoy }) => {
        await mockCtx.db.delete(bookmarks);
        await mockCtx.db.insert(bookmarks).values([
          { id: "link", type: BookmarkTypes.LINK, userId: testUserId },
          { id: "linkDecoy", type: BookmarkTypes.LINK, userId: testUserId },
          { id: "asset", type: BookmarkTypes.ASSET, userId: testUserId },
          { id: "assetDecoy", type: BookmarkTypes.ASSET, userId: testUserId },
        ]);
        await mockCtx.db.insert(bookmarkLinks).values([
          { id: "link", url: `https://example.com/${literal}/1` },
          { id: "linkDecoy", url: `https://example.com/${decoy}/1` },
        ]);
        await mockCtx.db.insert(bookmarkAssets).values([
          {
            id: "asset",
            assetType: "image",
            assetId: "a1",
            sourceUrl: `https://example.com/${literal}/2`,
          },
          {
            id: "assetDecoy",
            assetType: "image",
            assetId: "a2",
            sourceUrl: `https://example.com/${decoy}/2`,
          },
        ]);

        // Lowercased to check that matching stays case-insensitive.
        const url = literal.toLowerCase();
        const matches = await getBookmarkIdsFromMatcher(mockCtx, {
          type: "url",
          url,
          inverse: false,
        });
        expect(matches.sort()).toEqual(["asset", "link"]);
        const inverseMatches = await getBookmarkIdsFromMatcher(mockCtx, {
          type: "url",
          url,
          inverse: true,
        });
        expect(inverseMatches.sort()).toEqual(["assetDecoy", "linkDecoy"]);
      },
    );

    it.each(cases)(
      "should match $char literally in title matcher",
      async ({ literal, decoy }) => {
        await mockCtx.db.delete(bookmarks);
        await mockCtx.db.insert(bookmarks).values([
          {
            id: "text",
            type: BookmarkTypes.TEXT,
            userId: testUserId,
            title: `A ${literal} note`,
          },
          {
            id: "textDecoy",
            type: BookmarkTypes.TEXT,
            userId: testUserId,
            title: `A ${decoy} note`,
          },
          { id: "link", type: BookmarkTypes.LINK, userId: testUserId },
          { id: "linkDecoy", type: BookmarkTypes.LINK, userId: testUserId },
        ]);
        await mockCtx.db.insert(bookmarkLinks).values([
          {
            id: "link",
            url: "https://example.com/1",
            title: `A ${literal} page`,
          },
          {
            id: "linkDecoy",
            url: "https://example.com/2",
            title: `A ${decoy} page`,
          },
        ]);

        const title = literal.toLowerCase();
        const matches = await getBookmarkIdsFromMatcher(mockCtx, {
          type: "title",
          title,
          inverse: false,
        });
        expect(matches.sort()).toEqual(["link", "text"]);
        const inverseMatches = await getBookmarkIdsFromMatcher(mockCtx, {
          type: "title",
          title,
          inverse: true,
        });
        expect(inverseMatches.sort()).toEqual(["linkDecoy", "textDecoy"]);
      },
    );
  });

  it("should handle dateAfter matcher", async () => {
    const matcher: Matcher = {
      type: "dateAfter",
      dateAfter: new Date("2024-01-02"),
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b2", "b3", "b4", "b5", "b6"]);
  });

  it("should handle dateAfter matcher with inverse=true", async () => {
    const matcher: Matcher = {
      type: "dateAfter",
      dateAfter: new Date("2024-01-02"),
      inverse: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b1"]);
  });

  it("should handle dateBefore matcher", async () => {
    const matcher: Matcher = {
      type: "dateBefore",
      dateBefore: new Date("2024-01-02"),
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b1", "b2"]);
  });

  it("should handle type matcher", async () => {
    expect(
      (
        await getBookmarkIdsFromMatcher(mockCtx, {
          type: "type",
          typeName: BookmarkTypes.LINK,
          inverse: false,
        })
      ).sort(),
    ).toEqual(["b1", "b2", "b4"]);
    expect(
      (
        await getBookmarkIdsFromMatcher(mockCtx, {
          type: "type",
          typeName: BookmarkTypes.TEXT,
          inverse: false,
        })
      ).sort(),
    ).toEqual(["b3", "b5"]);
    expect(
      await getBookmarkIdsFromMatcher(mockCtx, {
        type: "type",
        typeName: BookmarkTypes.ASSET,
        inverse: false,
      }),
    ).toEqual(["b6"]);
  });

  it("should handle type matcher with inverse=true", async () => {
    expect(
      (
        await getBookmarkIdsFromMatcher(mockCtx, {
          type: "type",
          typeName: BookmarkTypes.LINK,
          inverse: true,
        })
      ).sort(),
    ).toEqual(["b3", "b5", "b6"]);
    expect(
      (
        await getBookmarkIdsFromMatcher(mockCtx, {
          type: "type",
          typeName: BookmarkTypes.TEXT,
          inverse: true,
        })
      ).sort(),
    ).toEqual(["b1", "b2", "b4", "b6"]);
    expect(
      (
        await getBookmarkIdsFromMatcher(mockCtx, {
          type: "type",
          typeName: BookmarkTypes.ASSET,
          inverse: true,
        })
      ).sort(),
    ).toEqual(["b1", "b2", "b3", "b4", "b5"]);
  });

  it("should handle dateBefore matcher with inverse=true", async () => {
    const matcher: Matcher = {
      type: "dateBefore",
      dateBefore: new Date("2024-01-02"),
      inverse: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b3", "b4", "b5", "b6"]);
  });

  it("should handle AND matcher", async () => {
    const matcher: Matcher = {
      type: "and",
      matchers: [
        { type: "archived", archived: true },
        { type: "favourited", favourited: true },
      ],
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b2"]);
  });

  it("should handle OR matcher #1", async () => {
    const matcher: Matcher = {
      type: "or",
      matchers: [
        { type: "archived", archived: true },
        { type: "favourited", favourited: true },
      ],
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b2", "b3", "b4", "b6"]);
  });

  it("should handle OR matcher #2", async () => {
    const matcher: Matcher = {
      type: "or",
      matchers: [
        { type: "listName", listName: "favorites", inverse: false },
        { type: "tagName", tagName: "work", inverse: false },
      ],
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b4", "b5"]);
  });

  it("should handle nested complex matchers", async () => {
    const matcher: Matcher = {
      type: "and",
      matchers: [
        {
          type: "or",
          matchers: [
            { type: "listName", listName: "favorites", inverse: false },
            { type: "tagName", tagName: "work", inverse: false },
          ],
        },
        {
          type: "or",
          matchers: [
            { type: "archived", archived: true },
            { type: "favourited", favourited: true },
          ],
        },
      ],
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b4"]);
  });

  it("should handle tagged matcher", async () => {
    const matcher: Matcher = { type: "tagged", tagged: true };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b1", "b2", "b4", "b5", "b6"]);
  });

  it("should handle tagged matcher with tagged=false", async () => {
    const matcher: Matcher = { type: "tagged", tagged: false };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b3"]);
  });

  it("should handle inlist matcher", async () => {
    const matcher: Matcher = { type: "inlist", inList: true };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b1", "b2", "b4", "b5", "b6"]);
  });

  it("should handle inlist matcher with inList=false", async () => {
    const matcher: Matcher = { type: "inlist", inList: false };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result).toEqual(["b3"]);
  });

  it("should handle rssFeedName matcher", async () => {
    const matcher: Matcher = {
      type: "rssFeedName",
      feedName: "feed1",
      inverse: false,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b1", "b5"]);
  });

  it("should handle rssFeedName matcher with inverse=true", async () => {
    const matcher: Matcher = {
      type: "rssFeedName",
      feedName: "feed1",
      inverse: true,
    };
    const result = await getBookmarkIdsFromMatcher(mockCtx, matcher);
    expect(result.sort()).toEqual(["b2", "b3", "b4", "b6"]);
  });

  it("should handle rssFeedName with missing feed, null bookmarkIds, and duplicate feed names", async () => {
    await mockCtx.db.insert(rssFeedsTable).values([
      { id: "f3", userId: testUserId, name: "feed1", url: "url3" },
      { id: "f-other", userId: "other-user", name: "missing-feed", url: "u4" },
    ]);
    await mockCtx.db.insert(rssFeedImportsTable).values([
      { id: "imp4", entryId: "entry4", rssFeedId: "f1", bookmarkId: null },
      { id: "imp5", entryId: "entry5", rssFeedId: "f3", bookmarkId: "b2" },
      { id: "imp6", entryId: "entry6", rssFeedId: "f-other", bookmarkId: "b1" },
    ]);

    expect(
      (
        await getBookmarkIdsFromMatcher(mockCtx, {
          type: "rssFeedName",
          feedName: "feed1",
          inverse: false,
        })
      ).sort(),
    ).toEqual(["b1", "b2", "b5"]);

    expect(
      (
        await getBookmarkIdsFromMatcher(mockCtx, {
          type: "rssFeedName",
          feedName: "feed1",
          inverse: true,
        })
      ).sort(),
    ).toEqual(["b3", "b4", "b6"]);

    expect(
      await getBookmarkIdsFromMatcher(mockCtx, {
        type: "rssFeedName",
        feedName: "missing-feed",
        inverse: false,
      }),
    ).toEqual([]);

    expect(
      (
        await getBookmarkIdsFromMatcher(mockCtx, {
          type: "rssFeedName",
          feedName: "missing-feed",
          inverse: true,
        })
      ).sort(),
    ).toEqual(["b1", "b2", "b3", "b4", "b5", "b6"]);
  });

  it("should match identical results with preferOrderedScan=true for tagName and hasHighlights", async () => {
    await mockCtx.db
      .insert(bookmarkTags)
      .values({ id: "t5", userId: testUserId, name: "TAG1" });
    await mockCtx.db
      .insert(tagsOnBookmarks)
      .values({ bookmarkId: "b2", tagId: "t5", attachedBy: "human" });
    await mockCtx.db.insert(highlights).values({
      id: "h3",
      bookmarkId: "b3",
      userId: testUserId,
      startOffset: 5,
      endOffset: 10,
      text: "is a",
    });

    const runOrdered = async (matcher: Matcher) => {
      const cond = await getBookmarksConditionFromMatcher(
        mockCtx,
        matcher,
        undefined,
        { preferOrderedScan: true },
      );
      const rows = await mockCtx.db
        .select({ id: bookmarks.id })
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, testUserId), cond));
      return rows.map((r) => r.id).sort();
    };

    expect(
      await runOrdered({ type: "tagName", tagName: "tag1", inverse: false }),
    ).toEqual(["b1", "b2"]);
    expect(
      await runOrdered({ type: "tagName", tagName: "tag2", inverse: false }),
    ).toEqual(["b2"]);
    expect(
      await runOrdered({ type: "tagName", tagName: "tag1", inverse: true }),
    ).toEqual(["b3", "b4", "b5", "b6"]);
    expect(
      await runOrdered({ type: "hasHighlights", hasHighlights: true }),
    ).toEqual(["b3"]);
    expect(
      await runOrdered({ type: "hasHighlights", hasHighlights: false }),
    ).toEqual(["b1", "b2", "b4", "b5", "b6"]);
  });

  it("should throw error for unknown matcher type", async () => {
    const matcher = { type: "unknown" } as unknown as Matcher;
    await expect(getBookmarkIdsFromMatcher(mockCtx, matcher)).rejects.toThrow(
      "Unknown matcher type",
    );
  });
});

describe("canvas matchers", () => {
  beforeEach(async () => {
    await mockCtx.db.insert(visualCanvases).values([
      { id: "c1", userId: testUserId, name: "Mood Board" },
      // Canvas names aren't unique.
      { id: "c2", userId: testUserId, name: "mood board" },
      { id: "c3", userId: testUserId, name: "Empty" },
      // Another user's canvas with the same name.
      { id: "c4", userId: "other-user", name: "Mood Board" },
    ]);
    await mockCtx.db.insert(visualCanvasItems).values([
      { id: "i1", canvasId: "c1", kind: "bookmark", bookmarkId: "b1" },
      { id: "i2", canvasId: "c1", kind: "note", bookmarkId: null },
      { id: "i3", canvasId: "c2", kind: "bookmark", bookmarkId: "b2" },
      // The same bookmark twice on one canvas must not duplicate results.
      { id: "i4", canvasId: "c2", kind: "bookmark", bookmarkId: "b2" },
      // Only reachable through the other user's canvas: must never match.
      { id: "i5", canvasId: "c4", kind: "bookmark", bookmarkId: "b3" },
      { id: "i6", canvasId: "c4", kind: "bookmark", bookmarkId: "b7" },
    ]);
  });

  it("matches every canvas with the name, case-insensitively", async () => {
    const result = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "canvasName",
      canvasName: "MOOD BOARD",
      inverse: false,
    });
    expect(result.sort()).toEqual(["b1", "b2"]);
  });

  it("excludes bookmarks on the named canvases with inverse=true", async () => {
    const result = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "canvasName",
      canvasName: "Mood Board",
      inverse: true,
    });
    expect(result.sort()).toEqual(["b3", "b4", "b5", "b6"]);
  });

  it("matches nothing for an empty or missing canvas", async () => {
    for (const canvasName of ["Empty", "does-not-exist"]) {
      const result = await getBookmarkIdsFromMatcher(mockCtx, {
        type: "canvasName",
        canvasName,
        inverse: false,
      });
      expect(result).toEqual([]);
    }
    const inverse = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "canvasName",
      canvasName: "does-not-exist",
      inverse: true,
    });
    expect(inverse.sort()).toEqual(["b1", "b2", "b3", "b4", "b5", "b6"]);
  });

  it("ignores another user's canvas with the same name", async () => {
    // b3 is only on other-user's "Mood Board".
    const result = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "canvasName",
      canvasName: "Mood Board",
      inverse: false,
    });
    expect(result).not.toContain("b3");

    const otherCtx: AuthedContext = {
      ...mockCtx,
      user: { ...mockCtx.user, id: "other-user" },
    };
    const otherResult = await getBookmarkIdsFromMatcher(otherCtx, {
      type: "canvasName",
      canvasName: "Mood Board",
      inverse: false,
    });
    // Results are scoped to the caller's bookmarks too.
    expect(otherResult).toEqual(["b7"]);
  });

  it("handles onCanvas", async () => {
    const onCanvas = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "onCanvas",
      onCanvas: true,
    });
    expect(onCanvas.sort()).toEqual(["b1", "b2"]);

    const notOnCanvas = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "onCanvas",
      onCanvas: false,
    });
    // b3 is only on another user's canvas, so it counts as not on a canvas.
    expect(notOnCanvas.sort()).toEqual(["b3", "b4", "b5", "b6"]);
  });

  it("combines with and/or groups", async () => {
    const result = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "or",
      matchers: [
        {
          type: "and",
          matchers: [
            { type: "onCanvas", onCanvas: true },
            { type: "favourited", favourited: true },
          ],
        },
        { type: "canvasName", canvasName: "empty", inverse: false },
        { type: "listName", listName: "work", inverse: false },
      ],
    });
    expect(result.sort()).toEqual(["b2", "b5"]);
  });

  it("works in smart lists", async () => {
    await mockCtx.db.insert(bookmarkLists).values({
      id: "l5",
      userId: testUserId,
      name: "unplaced favourites",
      icon: "🚀",
      type: "smart",
      query: '-canvas:"mood board" is:fav',
    });
    const viaList = await getBookmarkIdsFromMatcher(mockCtx, {
      type: "listName",
      listName: "unplaced favourites",
      inverse: false,
    });
    expect(viaList).toEqual(["b4"]);

    const preview = await SmartList.preview(mockCtx, "is:oncanvas -is:fav");
    expect(preview.count).toBe(1);
    expect(preview.sample.map((b) => b.id)).toEqual(["b1"]);
  });
});

describe("metadata matchers", () => {
  const ALL = ["b1", "b2", "b3", "b4", "b5", "b6"];
  const PAST = new Date("2020-01-01");

  // b2, b3 and b6 are archived, b5 has no metadata row, b7 is another user's.
  beforeEach(async () => {
    await mockCtx.db.insert(bookmarkMetadata).values([
      {
        bookmarkId: "b1",
        userId: testUserId,
        status: "try",
        resourceType: "article",
        subject: "Web Design",
        reviewDueAt: PAST,
      },
      {
        bookmarkId: "b2",
        userId: testUserId,
        status: "try",
        freshness: "outdated",
        subject: "web design",
        reviewDueAt: PAST,
      },
      {
        bookmarkId: "b4",
        userId: testUserId,
        status: "bogus",
        verification: "verified",
        subject: "Web",
        reviewDueAt: new Date(Date.now() + 86_400_000),
      },
      {
        bookmarkId: "b7",
        userId: "other-user",
        status: "try",
        resourceType: "article",
        freshness: "outdated",
        verification: "verified",
        subject: "Web Design",
        reviewDueAt: PAST,
      },
    ]);
    await mockCtx.db
      .update(bookmarkLinks)
      .set({ crawlStatus: "failure" })
      .where(eq(bookmarkLinks.id, "b4"));
  });

  const search = async (query: string, ctx = mockCtx) => {
    const { matcher, result, text } = parseSearchQuery(query);
    expect({ result, text }).toEqual({ result: "full", text: "" });
    return (await getBookmarkIdsFromMatcher(ctx, matcher)).sort();
  };

  it.each([
    ["status:try", ["b1"]],
    // An unknown stored value and a missing row are both the inbox.
    ["status:inbox", ["b4", "b5"]],
    ["status:archived", ["b2", "b3", "b6"]],
    ["type:article", ["b1"]],
    ["type:note", ["b3", "b5"]],
    ["freshness:outdated", ["b2"]],
    ["freshness:broken", ["b4"]],
    ["freshness:uncertain", ["b1", "b3", "b5", "b6"]],
    ["verification:verified", ["b4"]],
    ["verification:unverified", ["b1", "b2", "b3", "b5", "b6"]],
    // The whole subject, ignoring case
    ['subject:"WEB design"', ["b1", "b2"]],
    ["subject:web", ["b4"]],
    ["subject:none", []],
    // Not archived and not in the future
    ["is:reviewdue", ["b1"]],
  ])("%s, and its negation is everything else", async (query, expected) => {
    expect(await search(query)).toEqual(expected);
    expect(await search(`-${query}`)).toEqual(
      ALL.filter((id) => !expected.includes(id)),
    );
  });

  it("status:archived and is:archived agree", async () => {
    expect(await search("status:archived")).toEqual(
      await search("is:archived"),
    );
    expect(await search("-status:archived")).toEqual(
      await search("-is:archived"),
    );
  });

  it("matches exactly the values that are shown", async () => {
    const rows = await mockCtx.db.query.bookmarks.findMany({
      where: eq(bookmarks.userId, testUserId),
      with: { link: true, metadata: true },
    });
    const shown = rows.map((b) => ({
      id: b.id,
      ...toBookmarkMetadata({ bookmark: b, link: b.link, row: b.metadata }),
    }));
    for (const [prefix, field, values] of [
      ["status", "status", zResourceStatusSchema.options],
      ["type", "resourceType", zResourceTypeSchema.options],
      ["freshness", "freshness", zFreshnessSchema.options],
      ["verification", "verification", zVerificationSchema.options],
    ] as const) {
      for (const value of values) {
        expect(await search(`${prefix}:${value}`)).toEqual(
          shown
            .filter((b) => b[field] === value)
            .map((b) => b.id)
            .sort(),
        );
      }
    }
  });

  it("only searches the caller's bookmarks", async () => {
    const otherCtx: AuthedContext = {
      ...mockCtx,
      user: { ...mockCtx.user, id: "other-user" },
    };
    expect(await search("status:try", otherCtx)).toEqual(["b7"]);
    expect(await search("-status:try", otherCtx)).toEqual([]);
  });

  it("works in smart lists, also through list: and negated", async () => {
    await mockCtx.db.insert(bookmarkLists).values({
      id: "l6",
      userId: testUserId,
      name: "to try",
      icon: "🚀",
      type: "smart",
      query: "status:try type:article",
    });
    expect(await search('list:"to try"')).toEqual(["b1"]);
    expect(await search('-list:"to try"')).toEqual(
      ALL.filter((id) => id !== "b1"),
    );
    expect((await SmartList.preview(mockCtx, "status:inbox")).count).toBe(2);
    expect(
      await SmartList.getSizeForQuery(mockCtx, "l6", "status:archived", {
        hideArchived: true,
      }),
    ).toBe(3);
  });

  it("never scans other users' rows", async () => {
    const queries = [
      "status:try",
      "status:inbox",
      "status:archived",
      "type:article",
      "freshness:broken",
      "verification:verified",
      "subject:web",
      "is:reviewdue",
    ].flatMap((query) => [query, `-${query}`]);
    for (const query of queries) {
      for (const preferOrderedScan of [false, true]) {
        const { matcher } = parseSearchQuery(query);
        const condition = await getBookmarksConditionFromMatcher(
          mockCtx,
          matcher!,
          undefined,
          { preferOrderedScan },
        );
        const statement = mockCtx.db
          .select({ id: bookmarks.id })
          .from(bookmarks)
          .where(and(eq(bookmarks.userId, testUserId), condition))
          .orderBy(desc(bookmarks.createdAt), desc(bookmarks.id))
          .limit(20)
          .getSQL();
        const plan = mockCtx.db
          .all<{ detail: string }>(sql`EXPLAIN QUERY PLAN ${statement}`)
          .map((row) => row.detail);
        const details = `${query}\n${plan.join("\n")}`;
        expect(details).not.toMatch(/SCAN (bookmark|user)/);
        // Every index search is by user or by primary key.
        for (const step of plan.filter((d) => d.startsWith("SEARCH"))) {
          expect(step).toMatch(/\((userId=\?|id=\?|bookmarkId=\?)/);
        }
      }
    }
  });
});
