import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import { getSourceUrl } from "@karakeep/shared/utils/bookmarkUtils";

// Turns the library panel's filters into an existing bookmarks query:
// `bookmarks.getBookmarks` when nothing needs the search language (cursor
// paging, no id scan), `bookmarks.searchBookmarks` otherwise.

export const LIBRARY_KINDS = [
  "all",
  "images",
  "videos",
  "links",
  "instagram",
  "youtube",
  "pinterest",
  "reddit",
  "x",
  "websites",
] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

export type LibrarySort = "desc" | "asc";

export interface LibraryFilters {
  text: string;
  kind: LibraryKind;
  tag: { id: string; name: string } | null;
  list: { id: string; name: string } | null;
  sort: LibrarySort;
}

export const DEFAULT_LIBRARY_FILTERS: LibraryFilters = {
  text: "",
  kind: "all",
  tag: null,
  list: null,
  sort: "desc",
};

export type Platform =
  | "instagram"
  | "youtube"
  | "pinterest"
  | "reddit"
  | "x"
  | "web";

// `url:` matches a case-insensitive substring of the link (or an asset's
// source) URL. "//host" anchors short hosts so `x.com` doesn't match
// `dropbox.com`, ".host" catches subdomains such as `www.` and `mobile.`.
const PLATFORM_URL_TERMS: Record<Exclude<Platform, "web">, string[]> = {
  instagram: ["instagram.com", "//instagr.am"],
  youtube: ["youtube.com", "//youtu.be"],
  pinterest: ["pinterest.", "//pin.it"],
  reddit: ["reddit.com", "//redd.it"],
  x: ["//x.com", ".x.com", "twitter.com"],
};

// Links on these hosts or paths are videos. Uploads are only images or PDFs.
const VIDEO_URL_TERMS = [
  "youtube.com",
  "//youtu.be",
  "vimeo.com",
  "tiktok.com",
  "instagram.com/reel",
  "instagram.com/tv/",
  "twitch.tv",
  "dailymotion.com",
  "loom.com/share",
];

const PLATFORM_HOSTS: [Exclude<Platform, "web">, RegExp][] = [
  ["instagram", /(^|\.)(instagram\.com|instagr\.am)$/],
  ["youtube", /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/],
  ["pinterest", /(^|\.)(pinterest\.[a-z.]+|pin\.it)$/],
  ["reddit", /(^|\.)(reddit\.com|redd\.it)$/],
  ["x", /(^|\.)(x\.com|twitter\.com)$/],
];

const VIDEO_URL_PATTERN =
  /^https?:\/\/([^/]+\.)?(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|twitch\.tv|dailymotion\.com)(\/|$)|^https?:\/\/([^/]+\.)?instagram\.com\/(reels?|tv)\/|^https?:\/\/([^/]+\.)?loom\.com\/share\/|^https?:\/\/([^/]+\.)?(x|twitter)\.com\/[^/]+\/status\/\d+\/video\//i;

function anyOf(terms: string[]) {
  const parts = terms.map((t) => `url:${t}`);
  return parts.length === 1 ? parts[0] : `(${parts.join(" or ")})`;
}

/** A quoted search-language string, or null if it can't be quoted. */
export function quoteTerm(value: string): string | null {
  return value.includes('"') ? null : `"${value}"`;
}

function kindTerm(kind: LibraryKind): string | null {
  switch (kind) {
    case "all":
      return null;
    case "images":
      // There's no image-only qualifier: `is:media` also has PDFs, which
      // `matchesClientFilter` drops.
      return "is:media";
    case "videos":
      return anyOf(VIDEO_URL_TERMS);
    case "links":
      return "is:link";
    case "websites":
      return [
        "is:link",
        ...Object.values(PLATFORM_URL_TERMS)
          .flat()
          .map((t) => `-url:${t}`),
      ].join(" ");
    default:
      return anyOf(PLATFORM_URL_TERMS[kind]);
  }
}

export type LibraryQuery =
  | {
      type: "list";
      input: {
        sortOrder: LibrarySort;
        tagId?: string;
        listId?: string;
      };
    }
  | {
      type: "search";
      input: {
        text: string;
        sortOrder: LibrarySort;
        scope?: { type: "tag" | "list"; id: string };
      };
    };

export function buildLibraryQuery(filters: LibraryFilters): LibraryQuery {
  const text = filters.text.trim();
  const kind = kindTerm(filters.kind);
  const { tag, list, sort } = filters;

  // Nothing needs the search language: plain cursor paging, optionally
  // narrowed to one tag or list by id.
  if (!text && !kind && !(tag && list)) {
    return {
      type: "list",
      input: {
        sortOrder: sort,
        ...(tag ? { tagId: tag.id } : {}),
        ...(list ? { listId: list.id } : {}),
      },
    };
  }

  // The scope narrows by id (exact, and covers smart and shared lists).
  // Only one fits, so a tag next to a list goes in the query by name.
  const scope = list
    ? { type: "list" as const, id: list.id }
    : tag
      ? { type: "tag" as const, id: tag.id }
      : undefined;
  const tagTerm = tag && list ? quoteTerm(tag.name) : null;

  // The user's words go first: terms combine left to right, so any "or"
  // they type stays inside their part and the filters always apply.
  const parts = [text, kind, tagTerm ? `#${tagTerm}` : null].filter(
    (p): p is string => !!p,
  );
  return {
    type: "search",
    input: {
      text: parts.join(" "),
      sortOrder: sort,
      ...(scope ? { scope } : {}),
    },
  };
}

/** Filters the search language can't express, applied to fetched pages. */
export function matchesClientFilter(
  bookmark: ZBookmark,
  filters: Pick<LibraryFilters, "kind">,
) {
  if (filters.kind === "images") {
    return (
      bookmark.content.type === BookmarkTypes.ASSET &&
      bookmark.content.assetType === "image"
    );
  }
  return true;
}

export function hostOf(url: string | null | undefined) {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function getPlatform(url: string | null | undefined): Platform {
  const host = hostOf(url);
  if (!host) return "web";
  for (const [platform, pattern] of PLATFORM_HOSTS) {
    if (pattern.test(host)) return platform;
  }
  return "web";
}

/**
 * Video rule: a link whose crawl stored a video, or whose URL is on a video
 * host (YouTube, Vimeo, TikTok, Twitch, Dailymotion, Loom) or is an
 * Instagram reel/IGTV or X video post.
 */
export function isVideoBookmark(bookmark: ZBookmark) {
  if (bookmark.content.type !== BookmarkTypes.LINK) return false;
  if (bookmark.content.videoAssetId) return true;
  if (bookmark.assets.some((a) => a.assetType === "video")) return true;
  return VIDEO_URL_PATTERN.test(bookmark.content.url);
}

export type MediaKind = "video" | "image" | null;

export function getMediaKind(bookmark: ZBookmark): MediaKind {
  if (isVideoBookmark(bookmark)) return "video";
  if (
    bookmark.content.type === BookmarkTypes.ASSET &&
    bookmark.content.assetType === "image"
  ) {
    return "image";
  }
  return null;
}

export function getBookmarkPlatform(bookmark: ZBookmark): Platform {
  return getPlatform(getSourceUrl(bookmark));
}
