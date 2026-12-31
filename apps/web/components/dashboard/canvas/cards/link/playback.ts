import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import { getAssetUrl } from "@karakeep/shared/utils/assetUtils";
import { bookmarkMatchKey } from "@karakeep/shared/utils/url";

import { isVideoUrl } from "./platform";

export interface Playback {
  /** A saved video file, or the site's own player in an iframe. */
  type: "file" | "embed";
  src: string;
  /** The size the embed is laid out for; it's scaled to fit the card. */
  size?: { width: number; height: number };
}

// Instagram's embed is a page, not a player that adapts to its frame.
const INSTAGRAM_SIZE = { width: 360, height: 640 };

function embedUrl(url: string): string | null {
  if (!isVideoUrl(url)) return null;
  const [site, id] = bookmarkMatchKey(url)?.split(":") ?? [];
  if (site === "youtube")
    return `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1`;
  if (site === "instagram") return `https://www.instagram.com/reel/${id}/embed`;

  const { hostname, pathname } = new URL(url);
  if (/(^|\.)tiktok\.com$/.test(hostname)) {
    const video = /\/video\/(\d+)/.exec(pathname)?.[1];
    return video
      ? `https://www.tiktok.com/player/v1/${video}?autoplay=1`
      : null;
  }
  if (/(^|\.)vimeo\.com$/.test(hostname)) {
    // Unlisted videos have a second part, which the player needs as `h`.
    const [, video, hash] = /^\/(\d+)(?:\/(\w+))?/.exec(pathname) ?? [];
    return video
      ? `https://player.vimeo.com/video/${video}?autoplay=1${hash ? `&h=${hash}` : ""}`
      : null;
  }
  return null;
}

/** How to play the bookmark's video on its card, or null if it can't be. */
export function getPlayback(bookmark: ZBookmark): Playback | null {
  const content = bookmark.content;
  if (content.type !== BookmarkTypes.LINK) return null;
  if (content.videoAssetId)
    return { type: "file", src: getAssetUrl(content.videoAssetId) };
  const src = embedUrl(content.url);
  if (!src) return null;
  return src.startsWith("https://www.instagram.com/")
    ? { type: "embed", src, size: INSTAGRAM_SIZE }
    : { type: "embed", src };
}
