import { Hono } from "hono";
import { beforeEach, expect, test } from "vitest";

import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import type { Context } from "@karakeep/trpc";
import type { CustomTestContext } from "@karakeep/trpc/testUtils";
import { defaultBeforeEach } from "@karakeep/trpc/testUtils";

beforeEach<CustomTestContext>(defaultBeforeEach(true));

test<CustomTestContext>("the RSS feed of a list doesn't contain bookmark metadata", async ({
  apiCallers: [owner],
  db,
}) => {
  const { default: rss } = await import("./rss");
  const { id } = await owner.bookmarks.createBookmark({
    type: BookmarkTypes.LINK,
    url: "https://example.com/page",
    title: "Shown title",
  });
  await owner.bookmarkMetadata.update({
    bookmarkIds: [id],
    status: "try",
    resourceType: "workflow",
    subject: "SecretSubject",
    application: "SecretApplication",
    freshness: "outdated",
    verification: "verified",
  });
  const { id: listId } = await owner.lists.create({
    name: "Feed",
    icon: "x",
    type: "manual",
  });
  await owner.lists.addToList({ listId, bookmarkId: id });
  await owner.lists.edit({ listId, public: true });

  const app = new Hono<{ Variables: { ctx: Context } }>()
    .use(async (c, next) => {
      c.set("ctx", { user: null, auth: null, db, req: { ip: null } });
      await next();
    })
    .route("/rss", rss);
  const response = await app.request(`/rss/lists/${listId}`);
  const feed = await response.text();

  expect(response.status).toBe(200);
  expect(feed).toContain("Shown title");
  for (const leak of [
    "Secret",
    "metadata",
    "workflow",
    "outdated",
    "verified",
  ]) {
    expect(feed).not.toContain(leak);
  }
});
