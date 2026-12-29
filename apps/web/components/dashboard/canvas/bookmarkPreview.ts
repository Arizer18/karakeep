import { getAssetUrl } from "@karakeep/shared/utils/assetUtils";
import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import {
  getBookmarkLinkImageUrl,
  getBookmarkTitle,
  getSourceUrl,
} from "@karakeep/shared/utils/bookmarkUtils";

export interface BookmarkPreview {
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  text: string | null;
  sourceUrl: string | null;
}

function hostOf(url: string | null) {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function getBookmarkPreview(bookmark: ZBookmark): BookmarkPreview {
  const sourceUrl = getSourceUrl(bookmark);
  const content = bookmark.content;
  let imageUrl: string | null = null;
  let text: string | null = null;
  if (content.type === BookmarkTypes.LINK) {
    imageUrl = getBookmarkLinkImageUrl(content)?.url ?? null;
  } else if (content.type === BookmarkTypes.ASSET) {
    if (content.assetType === "image") {
      imageUrl = getAssetUrl(content.assetId);
    }
  } else if (content.type === BookmarkTypes.TEXT) {
    text = content.text;
  }
  const title = getBookmarkTitle(bookmark) ?? text?.split("\n")[0] ?? "";
  return {
    title: title.trim(),
    subtitle: hostOf(sourceUrl),
    imageUrl,
    text,
    sourceUrl,
  };
}
