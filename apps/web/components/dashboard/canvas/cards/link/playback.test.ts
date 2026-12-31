import { describe, expect, it } from "vitest";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";

import { getPlayback } from "./playback";

const link = (url: string, videoAssetId?: string) =>
  ({ content: { type: "link", url, videoAssetId } }) as ZBookmark;

describe("getPlayback", () => {
  it.each([
    [
      "https://www.youtube.com/watch?app=desktop&v=yvFUwfw5834",
      "youtube.com/embed/yvFUwfw5834?",
    ],
    ["https://youtu.be/yvFUwfw5834?si=x", "youtube.com/embed/yvFUwfw5834?"],
    [
      "https://www.youtube.com/shorts/yvFUwfw5834",
      "youtube.com/embed/yvFUwfw5834?",
    ],
    [
      "https://www.instagram.com/reel/DfeIuzRMHn5/?utm_source=x",
      "instagram.com/reel/DfeIuzRMHn5/embed",
    ],
    [
      "https://www.tiktok.com/@a/video/123",
      "tiktok.com/player/v1/123?autoplay=1",
    ],
    ["https://vimeo.com/123", "player.vimeo.com/video/123?autoplay=1"],
    [
      "https://vimeo.com/123/abc",
      "player.vimeo.com/video/123?autoplay=1&h=abc",
    ],
  ])("embeds %s", (url, expected) => {
    const playback = getPlayback(link(url));
    expect(playback?.type).toBe("embed");
    expect(playback?.src).toContain(expected);
  });

  it("prefers the saved video file", () => {
    expect(getPlayback(link("https://youtu.be/yvFUwfw5834", "a1"))).toEqual({
      type: "file",
      src: "/api/assets/a1",
    });
  });

  it.each([
    "https://example.com/a",
    "https://www.youtube.com/@channel",
    "https://www.instagram.com/p/DhmYe_QpFXf/",
    "https://notvimeo.com/123",
    "not a url",
  ])("doesn't play %s", (url) => {
    expect(getPlayback(link(url))).toBeNull();
  });
});
