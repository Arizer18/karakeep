import { describe, expect, it } from "vitest";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { parseSearchQuery } from "@karakeep/shared/searchQueryParser";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import type { LibraryFilters } from "./libraryQuery";
import {
  buildLibraryQuery,
  DEFAULT_LIBRARY_FILTERS,
  getMediaKind,
  getPlatform,
  isVideoBookmark,
  LIBRARY_KINDS,
  matchesClientFilter,
} from "./libraryQuery";

const filters = (f: Partial<LibraryFilters>): LibraryFilters => ({
  ...DEFAULT_LIBRARY_FILTERS,
  ...f,
});

function searchText(f: Partial<LibraryFilters>) {
  const q = buildLibraryQuery(filters(f));
  if (q.type !== "search") throw new Error(`expected search, got ${q.type}`);
  return q.input.text;
}

const tag = { id: "t1", name: "mood board" };
const list = { id: "l1", name: "Inspo" };

describe("buildLibraryQuery", () => {
  it("uses plain paging with no filters", () => {
    expect(buildLibraryQuery(DEFAULT_LIBRARY_FILTERS)).toEqual({
      type: "list",
      input: { sortOrder: "desc" },
    });
    expect(buildLibraryQuery(filters({ sort: "asc" }))).toEqual({
      type: "list",
      input: { sortOrder: "asc" },
    });
  });

  it("ignores whitespace-only text", () => {
    expect(buildLibraryQuery(filters({ text: "   " })).type).toBe("list");
  });

  it("pages one tag or one list by id without the search language", () => {
    expect(buildLibraryQuery(filters({ tag }))).toEqual({
      type: "list",
      input: { sortOrder: "desc", tagId: "t1" },
    });
    expect(buildLibraryQuery(filters({ list, sort: "asc" }))).toEqual({
      type: "list",
      input: { sortOrder: "asc", listId: "l1" },
    });
  });

  it.each([
    ["images", "is:media"],
    ["links", "is:link"],
    ["instagram", "(url:instagram.com or url://instagr.am)"],
    ["youtube", "(url:youtube.com or url://youtu.be)"],
    ["pinterest", "(url:pinterest. or url://pin.it)"],
    ["reddit", "(url:reddit.com or url://redd.it)"],
    ["x", "(url://x.com or url:.x.com or url:twitter.com)"],
    [
      "websites",
      "is:link -url:instagram.com -url://instagr.am -url:youtube.com -url://youtu.be -url:pinterest. -url://pin.it -url:reddit.com -url://redd.it -url://x.com -url:.x.com -url:twitter.com",
    ],
  ] as const)("%s -> %s", (kind, text) => {
    expect(searchText({ kind })).toBe(text);
  });

  it("videos match known video hosts and paths", () => {
    const text = searchText({ kind: "videos" });
    expect(text).toMatch(
      /^\(url:youtube\.com or .* or url:loom\.com\/share\)$/,
    );
    expect(text).toContain("url:instagram.com/reel");
    expect(text).toContain("url:vimeo.com");
  });

  it("puts the user's words first and the filters after", () => {
    expect(searchText({ text: " cats ", kind: "links" })).toBe("cats is:link");
    // The user's "or" stays grouped on the left; the filter applies to both.
    const q = parseSearchQuery(searchText({ text: "#a or #b", kind: "links" }));
    expect(q.matcher).toEqual({
      type: "and",
      matchers: [
        {
          type: "or",
          matchers: [
            { type: "tagName", tagName: "a", inverse: false },
            { type: "tagName", tagName: "b", inverse: false },
          ],
        },
        { type: "type", typeName: BookmarkTypes.LINK, inverse: false },
      ],
    });
  });

  it("scopes a list or tag by id when searching", () => {
    expect(buildLibraryQuery(filters({ text: "red", list }))).toEqual({
      type: "search",
      input: {
        text: "red",
        sortOrder: "desc",
        scope: { type: "list", id: "l1" },
      },
    });
    expect(
      buildLibraryQuery(filters({ kind: "youtube", tag, sort: "asc" })),
    ).toEqual({
      type: "search",
      input: {
        text: "(url:youtube.com or url://youtu.be)",
        sortOrder: "asc",
        scope: { type: "tag", id: "t1" },
      },
    });
  });

  it("puts the tag in the query by name when a list is also picked", () => {
    expect(buildLibraryQuery(filters({ tag, list }))).toEqual({
      type: "search",
      input: {
        text: '#"mood board"',
        sortOrder: "desc",
        scope: { type: "list", id: "l1" },
      },
    });
  });

  it("produces queries the parser understands fully", () => {
    for (const kind of LIBRARY_KINDS) {
      for (const f of [{ kind }, { kind, tag, list }, { kind, text: "x" }]) {
        const q = buildLibraryQuery(filters(f));
        if (q.type !== "search") continue;
        const parsed = parseSearchQuery(q.input.text);
        // Only the free text is left over; every filter became a matcher.
        expect(parsed.text).toBe("text" in f ? f.text : "");
        if (kind !== "all" || "tag" in f) {
          expect(parsed.matcher).toBeDefined();
        }
      }
    }
  });

  it("parses the websites filter into url exclusions on links", () => {
    const parsed = parseSearchQuery(searchText({ kind: "websites" }));
    expect(parsed.matcher?.type).toBe("and");
    const matchers =
      parsed.matcher?.type === "and" ? parsed.matcher.matchers : [];
    expect(matchers[0]).toEqual({
      type: "type",
      typeName: BookmarkTypes.LINK,
      inverse: false,
    });
    expect(matchers.slice(1)).toContainEqual({
      type: "url",
      url: "//x.com",
      inverse: true,
    });
    expect(matchers.slice(1).every((m) => m.type === "url" && m.inverse)).toBe(
      true,
    );
  });
});

function bookmark(
  content: ZBookmark["content"],
  assets: ZBookmark["assets"] = [],
): ZBookmark {
  return {
    id: "b",
    createdAt: new Date(),
    modifiedAt: null,
    title: null,
    archived: false,
    favourited: false,
    taggingStatus: null,
    summarizationStatus: null,
    embeddingStatus: null,
    userId: "u",
    tags: [],
    content,
    assets,
  };
}
const link = (url: string, extra: object = {}) =>
  bookmark({ type: BookmarkTypes.LINK, url, ...extra });
const asset = (assetType: "image" | "pdf") =>
  bookmark({ type: BookmarkTypes.ASSET, assetType, assetId: "a" });

describe("platform and media detection", () => {
  it.each([
    ["https://www.instagram.com/p/abc/", "instagram"],
    ["https://youtu.be/xyz", "youtube"],
    ["https://m.youtube.com/watch?v=1", "youtube"],
    ["https://www.pinterest.co.uk/pin/1/", "pinterest"],
    ["https://pin.it/abc", "pinterest"],
    ["https://old.reddit.com/r/x", "reddit"],
    ["https://x.com/a/status/1", "x"],
    ["https://mobile.twitter.com/a", "x"],
    ["https://www.dropbox.com/s/1", "web"],
    ["https://netflix.com", "web"],
    ["not a url", "web"],
  ])("%s is %s", (url, platform) => {
    expect(getPlatform(url)).toBe(platform);
  });

  it.each([
    ["https://www.youtube.com/watch?v=1", true],
    ["https://www.youtube.com/shorts/1", true],
    ["https://vimeo.com/123", true],
    ["https://www.tiktok.com/@a/video/1", true],
    ["https://www.instagram.com/reel/abc/", true],
    ["https://www.instagram.com/p/abc/", false],
    ["https://x.com/a/status/1/video/1", true],
    ["https://x.com/a/status/1", false],
    ["https://example.com/youtube.com", false],
  ])("%s video: %s", (url, video) => {
    expect(isVideoBookmark(link(url))).toBe(video);
  });

  it("counts links with a crawled video as videos", () => {
    expect(
      isVideoBookmark(link("https://example.com", { videoAssetId: "v" })),
    ).toBe(true);
    expect(
      isVideoBookmark(
        bookmark({ type: BookmarkTypes.LINK, url: "https://e.com" }, [
          { id: "v", assetType: "video" },
        ]),
      ),
    ).toBe(true);
  });

  it("labels image uploads and keeps PDFs out of Images", () => {
    expect(getMediaKind(asset("image"))).toBe("image");
    expect(getMediaKind(asset("pdf"))).toBeNull();
    expect(matchesClientFilter(asset("image"), { kind: "images" })).toBe(true);
    expect(matchesClientFilter(asset("pdf"), { kind: "images" })).toBe(false);
    expect(matchesClientFilter(asset("pdf"), { kind: "all" })).toBe(true);
  });
});
