import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import {
  bookmarkLinks,
  bookmarkMetadata,
  bookmarks,
} from "@karakeep/db/schema";
import { zResourceStatusSchema } from "@karakeep/shared/types/bookmarkMetadata";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import type { TestDB } from "../testUtils";
import { getTestDB, seedUsers } from "../testUtils";
import {
  effectiveFreshnessSql,
  effectiveResourceTypeSql,
  effectiveStatusSql,
  effectiveVerificationSql,
  reviewDueCondition,
  statusCondition,
  toBookmarkMetadata,
} from "./bookmarkMetadata";

let db: TestDB;
let userId: string;
let otherUserId: string;

beforeEach(async () => {
  db = getTestDB();
  [{ id: userId }, { id: otherUserId }] = await seedUsers(db);
});

function addBookmark(
  bookmark: Partial<typeof bookmarks.$inferInsert> = {},
  link: Partial<typeof bookmarkLinks.$inferInsert> | null = {},
  metadata: Partial<typeof bookmarkMetadata.$inferInsert> | null = null,
) {
  const [{ id }] = db
    .insert(bookmarks)
    .values({ userId, type: BookmarkTypes.LINK, ...bookmark })
    .returning()
    .all();
  if (link) {
    db.insert(bookmarkLinks)
      .values({ id, url: "https://example.com", ...link })
      .run();
  }
  if (metadata) {
    db.insert(bookmarkMetadata)
      .values({
        bookmarkId: id,
        userId: bookmark.userId ?? userId,
        ...metadata,
      })
      .run();
  }
  return id;
}

// Every bookmark's shown values according to JS and according to SQL.
function bothWays() {
  const rows = db.query.bookmarks
    .findMany({ with: { link: true, metadata: true } })
    .sync();
  const js = Object.fromEntries(
    rows.map((b) => {
      const m = toBookmarkMetadata({
        bookmark: b,
        link: b.link,
        row: b.metadata,
      });
      return [
        b.id,
        {
          url: b.link?.url,
          status: m.status,
          resourceType: m.resourceType,
          freshness: m.freshness,
          verification: m.verification,
        },
      ];
    }),
  );
  const inSql = Object.fromEntries(
    db
      .select({
        id: bookmarks.id,
        status: effectiveStatusSql,
        resourceType: effectiveResourceTypeSql,
        freshness: effectiveFreshnessSql,
        verification: effectiveVerificationSql,
      })
      .from(bookmarks)
      .all()
      .map(({ id, ...rest }) => [id, { url: js[id].url, ...rest }]),
  );
  return { js, inSql };
}

describe("JS and SQL agree", () => {
  it("on the type of a URL", () => {
    const hosts = [
      "github.com",
      "www.github.com",
      "GitHub.com",
      "gist.github.com",
      "gitlab.com",
      "npmjs.com",
      "youtube.com",
      "youtu.be",
      "vimeo.com",
      "www.tiktok.com",
      "instagram.com",
      "arxiv.org",
      "doi.org",
      "docs.docker.com",
      "docs.google.com",
      "x.readthedocs.io",
      "www.www.github.com",
      "github.com:443",
      "me@github.com",
      "exämple.com",
      "",
    ];
    const paths = [
      "",
      "/",
      "//",
      "/a",
      "/a/b",
      "/A/B/c?d=e/f#g",
      "/a//b",
      "/features/actions",
      "/FEATURES/actions",
      "?q=/a/b",
      "#/a/b",
      "/a#x?y/b",
      "/a?x#y/b",
      "/package/zod",
      "/watch?v=1",
      "/shorts/1",
      "/123",
      "/12a",
      "/@me/video/1",
      "/reel/x/",
      "/me/reel/x",
      "/abs/1",
      "/10.1000/x",
      "/docs",
      "/docs/",
      "/docs?x",
      "/DOCS/É/é",
      "/documentation/a",
      "/[a]/*",
      "/日本/語",
      "/a\n/b",
    ];
    for (const scheme of ["https://", "HTTP://", "ftp://", ""]) {
      for (const host of hosts) {
        for (const path of paths) {
          addBookmark({}, { url: scheme + host + path });
        }
      }
    }
    const { js, inSql } = bothWays();
    expect(inSql).toEqual(js);
    const types = new Set(Object.values(js).map((m) => m.resourceType));
    expect([...types].sort()).toEqual(
      [null, "documentation", "paper", "repository", "video"].sort(),
    );
  });

  it("on stored, missing and unknown values", () => {
    addBookmark({ type: BookmarkTypes.TEXT }, null);
    addBookmark({ type: BookmarkTypes.ASSET }, null);
    // A link bookmark without its link row
    addBookmark({}, null);
    for (const archived of [false, true]) {
      for (const value of [null, "", "bogus", "INBOX", "inbox", "archived"]) {
        addBookmark(
          { archived },
          { url: "https://github.com/a/b" },
          {
            status: value,
            resourceType: value,
            freshness: value,
            verification: value,
          },
        );
      }
      addBookmark(
        { archived },
        { crawlStatus: "failure" },
        {
          status: "try",
          resourceType: "tool",
          freshness: "current",
          verification: "failed",
        },
      );
    }
    for (const crawlStatus of [
      "pending",
      "failure",
      "success",
      null,
    ] as const) {
      for (const crawlStatusCode of [null, 0, 199, 200, 299, 300, 404]) {
        addBookmark({}, { crawlStatus, crawlStatusCode });
      }
    }
    const { js, inSql } = bothWays();
    expect(inSql).toEqual(js);
  });
});

describe("toBookmarkMetadata", () => {
  const read = (row: Partial<typeof bookmarkMetadata.$inferSelect>) =>
    toBookmarkMetadata({
      bookmark: { type: BookmarkTypes.LINK, archived: false },
      link: null,
      row: row as typeof bookmarkMetadata.$inferSelect,
    });

  it("survives malformed suggestions and dates", () => {
    for (const aiSuggestions of ["{", "null", "[]", "3", '"x"', "{}"]) {
      expect(read({ aiSuggestions }).suggestions).toBeNull();
    }
    expect(read({ reviewDueAt: new Date(NaN) }).reviewDueAt).toBeNull();
  });

  it("keeps the good suggestions next to a bad one", () => {
    expect(
      read({
        aiSuggestions: JSON.stringify({
          resourceType: "spaceship",
          subject: "Design",
          extra: 1,
        }),
      }).suggestions,
    ).toEqual({ resourceType: null, subject: "Design", application: null });
  });

  it("never shows a suggestion as a value", () => {
    const metadata = read({
      aiSuggestions: JSON.stringify({ resourceType: "tool", subject: "AI" }),
    });
    expect(metadata.resourceType).toBeNull();
    expect(metadata.subject).toBeNull();
  });
});

describe("conditions", () => {
  const ids = (condition: ReturnType<typeof statusCondition>) =>
    db
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .where(sql`${eq(bookmarks.userId, userId)} AND ${condition}`)
      .all()
      .map((b) => b.id)
      .sort();

  it("statusCondition selects what is shown", () => {
    for (const archived of [false, true]) {
      for (const status of [null, "bogus", "explore", "try", "active"]) {
        addBookmark({ archived }, {}, { status });
        addBookmark({ archived, userId: otherUserId }, {}, { status });
      }
      addBookmark({ archived });
    }
    for (const status of zResourceStatusSchema.options) {
      const expected = ids(sql`${effectiveStatusSql} = ${status}`);
      expect(ids(statusCondition(userId, status))).toEqual(expected);
      expect(
        ids(statusCondition(userId, status, { preferOrderedScan: true })),
      ).toEqual(expected);
    }
  });

  it("reviewDueCondition selects dates that have passed", () => {
    const now = new Date("2026-06-01T00:00:00Z");
    const due = addBookmark({}, {}, { reviewDueAt: now });
    addBookmark({}, {}, { reviewDueAt: new Date(now.getTime() + 1000) });
    addBookmark({ archived: true }, {}, { reviewDueAt: now });
    addBookmark({}, {}, { reviewDueAt: null });
    addBookmark();
    addBookmark({ userId: otherUserId }, {}, { reviewDueAt: now });
    expect(ids(reviewDueCondition(userId, now))).toEqual([due]);
  });

  it("uses the indexes", () => {
    const plan = (condition: ReturnType<typeof statusCondition>) =>
      db
        .all<{ detail: string }>(
          sql`EXPLAIN QUERY PLAN SELECT id FROM ${bookmarks} WHERE ${eq(bookmarks.userId, userId)} AND ${condition} ORDER BY ${bookmarks.createdAt} DESC, ${bookmarks.id} DESC LIMIT 20`,
        )
        .map((r) => r.detail)
        .join("\n");

    expect(plan(statusCondition(userId, "try"))).toContain(
      "bookmarkMetadata_userId_status_bookmarkId_idx",
    );
    expect(plan(reviewDueCondition(userId))).toContain(
      "bookmarkMetadata_userId_reviewDueAt_bookmarkId_idx",
    );
    for (const condition of [
      statusCondition(userId, "inbox"),
      statusCondition(userId, "try", { preferOrderedScan: true }),
      sql`${effectiveResourceTypeSql} = 'repository'`,
      sql`${effectiveFreshnessSql} = 'broken'`,
    ]) {
      const detail = plan(condition);
      // One user's bookmarks in page order, with a primary key probe for each
      expect(detail).toMatch(/bookmarks_userId_\w*lastSavedAt_id_idx/);
      expect(detail).not.toMatch(/SCAN bookmark|USE TEMP B-TREE/);
    }
  });
});
