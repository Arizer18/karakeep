import { describe, expect, it } from "vitest";

import { BookmarkTypes } from "../types/bookmarks";
import {
  defaultResourceType,
  RESOURCE_TYPE_RULES,
  resourceTypeFromUrl,
} from "./resourceType";

describe("resourceTypeFromUrl", () => {
  it.each([
    ["https://github.com/karakeep-app/karakeep", "repository"],
    ["https://www.GitHub.com/a/b/issues/3?x=1#y", "repository"],
    ["https://github.com/features/actions", null],
    ["https://github.com/orgs/a/repositories", null],
    ["https://github.com/karakeep-app", null],
    ["https://github.com/karakeep-app/", null],
    ["https://github.com/search?q=a/b", null],
    ["https://gist.github.com/a/b", null],
    ["https://notgithub.com/a/b", null],
    ["https://example.com/?u=github.com/a/b", null],
    ["https://docs.github.com/en/actions", "documentation"],
    ["https://gitlab.com/explore/projects", null],
    ["https://www.npmjs.com/package/zod", "repository"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "video"],
    ["https://www.youtube.com/@channel", null],
    ["https://youtu.be/dQw4w9WgXcQ", "video"],
    ["https://youtu.be/", null],
    ["https://vimeo.com/123456", "video"],
    ["https://vimeo.com/features", null],
    ["https://www.tiktok.com/@me/video/1", "video"],
    ["https://www.instagram.com/reel/abc/", "video"],
    ["https://www.instagram.com/p/abc/", null],
    ["https://arxiv.org/abs/1706.03762", "paper"],
    ["https://docs.docker.com/get-started/", "documentation"],
    ["https://docs.google.com/document/d/1", null],
    ["https://example.com/docs", "documentation"],
    ["https://example.com/docs/intro", "documentation"],
    ["https://example.com/docsify", null],
    ["https://example.com", null],
    ["https://", null],
    ["not a url", null],
    ["ftp://github.com/a/b", null],
    ["", null],
  ])("%s is %s", (url, type) => {
    expect(resourceTypeFromUrl(url)).toBe(type);
  });
});

it("gives text bookmarks a type and assets none", () => {
  expect(defaultResourceType({ type: BookmarkTypes.TEXT })).toBe("note");
  expect(defaultResourceType({ type: BookmarkTypes.ASSET })).toBeNull();
  expect(defaultResourceType({ type: BookmarkTypes.LINK })).toBeNull();
});

it("only uses patterns that mean the same in SQLite and JS", () => {
  for (const { hosts, paths = [], notPaths = [] } of RESOURCE_TYPE_RULES) {
    for (const pattern of [...hosts, ...paths, ...notPaths]) {
      const rest = pattern.replace(/\*|\[\^\/\]|\[0-9\]/g, "");
      expect(rest).toMatch(/^[a-z0-9./-]*$/);
    }
  }
});
