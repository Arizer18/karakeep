import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  assets,
  AssetTypes,
  bookmarkLinks,
  bookmarks,
  bookmarkTexts,
  users,
} from "@karakeep/db/schema";
import type { ZApiKeyScope } from "@karakeep/shared/types/apiKeys";
import type {
  ZBookmarkMetadata,
  ZMetadataSuggestions,
  ZUpdateBookmarkMetadataRequest,
} from "@karakeep/shared/types/bookmarkMetadata";
import {
  MAX_METADATA_APPLICATION_LENGTH,
  MAX_METADATA_BULK_UPDATE,
  MAX_METADATA_SUBJECT_LENGTH,
  zFreshnessSchema,
  zResourceStatusSchema,
  zResourceTypeSchema,
  zStoredResourceStatusSchema,
  zVerificationSchema,
} from "@karakeep/shared/types/bookmarkMetadata";
import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import type { APICallerType, CustomTestContext, TestDB } from "../testUtils";
import {
  defaultBeforeEach,
  getApiCaller,
  getTestQueueMocks,
} from "../testUtils";

// Tests the contract in packages/shared/types/bookmarkMetadata.ts through the
// API. Raw SQL is used only for states the API can't produce.

// A search index that holds every bookmark and applies the id filter.
vi.mock("@karakeep/shared/search", async (original) => ({
  ...(await original<typeof import("@karakeep/shared/search")>()),
  getSearchClient: vi.fn(async () => ({
    search: async (req: {
      filter: { type: string; field: string; values: string[] }[];
      limit: number;
      offset?: number;
    }) => {
      const ids = req.filter.find((f) => f.type === "in")?.values ?? [];
      const offset = req.offset ?? 0;
      return {
        hits: ids
          .slice(offset, offset + req.limit)
          .map((id, i) => ({ id, score: 1 - (offset + i) / 10_000 })),
        totalHits: ids.length,
        processingTimeMs: 0,
      };
    },
  })),
}));

beforeEach<CustomTestContext>(async (context) => {
  await defaultBeforeEach(true)(context);
  Object.values(getTestQueueMocks()).forEach((m) => m.mockReset());
});

const PAST = new Date("2020-01-02T03:04:05Z");
const FUTURE = new Date("2099-01-02T03:04:05Z");

type Update = Omit<ZUpdateBookmarkMetadataRequest, "bookmarkIds">;

function set(api: APICallerType, id: string | string[], update: Update) {
  return api.bookmarkMetadata.update({ bookmarkIds: [id].flat(), ...update });
}

async function get(api: APICallerType, bookmarkId: string) {
  return await api.bookmarks.getBookmark({ bookmarkId });
}

async function meta(
  api: APICallerType,
  bookmarkId: string,
): Promise<ZBookmarkMetadata> {
  const { metadata } = await get(api, bookmarkId);
  expect(metadata).toBeDefined();
  return metadata!;
}

async function subjects(api: APICallerType) {
  return (await api.bookmarkMetadata.subjects()).subjects;
}

let seq = 0;
async function addText(api: APICallerType, text = `text ${seq++}`) {
  return (
    await api.bookmarks.createBookmark({ type: BookmarkTypes.TEXT, text })
  ).id;
}
async function addLink(
  api: APICallerType,
  url = `https://example.com/page-${seq++}`,
) {
  return (await api.bookmarks.createBookmark({ type: BookmarkTypes.LINK, url }))
    .id;
}
async function addAsset(api: APICallerType, db: TestDB) {
  const assetId = `asset-${seq++}`;
  await db.insert(assets).values({
    id: assetId,
    assetType: AssetTypes.USER_UPLOADED,
    contentType: "image/png",
    size: 1,
    userId: (await api.users.whoami()).id,
  });
  return (
    await api.bookmarks.createBookmark({
      type: BookmarkTypes.ASSET,
      assetType: "image",
      assetId,
    })
  ).id;
}

function rawSet(db: TestDB, id: string, column: string, value: unknown) {
  db.run(
    sql`UPDATE bookmarkMetadata SET ${sql.identifier(column)} = ${value} WHERE bookmarkId = ${id}`,
  );
}

function rowCount(db: TestDB) {
  return db.get<{ n: number }>(sql`SELECT count(*) AS n FROM bookmarkMetadata`)
    .n;
}

function setCrawl(
  db: TestDB,
  id: string,
  crawlStatus: "success" | "failure" | "pending" | null,
  crawlStatusCode: number | null,
) {
  return db
    .update(bookmarkLinks)
    .set({ crawlStatus, crawlStatusCode })
    .where(eq(bookmarkLinks.id, id));
}

async function suggest(
  db: TestDB,
  bookmarkId: string,
  suggestions: ZMetadataSuggestions,
) {
  // Imported late, so that testUtils mocks the queues first.
  const { saveAiSuggestions } = await import("../models/bookmarkMetadata");
  await saveAiSuggestions(db, {
    bookmarkId,
    suggestions,
    version: "test:v1",
  });
}

async function allPages(
  fetch: (
    cursor: never,
  ) => Promise<{ bookmarks: ZBookmark[]; nextCursor: unknown }>,
) {
  const ids: string[] = [];
  let cursor: unknown = undefined;
  for (let i = 0; i < 200; i++) {
    const page = await fetch(cursor as never);
    ids.push(...page.bookmarks.map((b) => b.id));
    if (!page.nextCursor) {
      return ids;
    }
    cursor = page.nextCursor;
  }
  throw new Error("pagination doesn't end");
}

async function bySmartList(api: APICallerType, query: string, limit = 100) {
  const list = await api.lists.create({
    name: query,
    icon: "x",
    type: "smart",
    query,
  });
  return await allPages((cursor) =>
    api.bookmarks.getBookmarks({ listId: list.id, limit, cursor }),
  );
}

async function bySearch(api: APICallerType, text: string, limit = 100) {
  return await allPages((cursor) =>
    api.bookmarks.searchBookmarks({ text, limit, cursor }),
  );
}

async function share(
  owner: APICallerType,
  collaborator: APICallerType,
  bookmarkId: string,
  role: "viewer" | "editor",
) {
  const list = await owner.lists.create({
    name: "Shared",
    icon: "x",
    type: "manual",
  });
  await owner.lists.addToList({ listId: list.id, bookmarkId });
  const { invitationId } = await owner.lists.addCollaborator({
    listId: list.id,
    email: (await collaborator.users.whoami()).email!,
    role,
  });
  await collaborator.lists.acceptInvitation({ invitationId });
  return list.id;
}

const DEFAULTS = {
  status: "inbox",
  subject: null,
  application: null,
  freshness: "uncertain",
  freshnessSource: "default",
  verification: "unverified",
  lastReviewedAt: null,
  lastVerifiedAt: null,
  reviewDueAt: null,
  suggestions: null,
} as const;

describe("defaults without a stored row", () => {
  test<CustomTestContext>("every bookmark type loads with the defaults", async ({
    apiCallers: [api],
    db,
  }) => {
    const link = await addLink(api);
    const text = await addText(api);
    const asset = await addAsset(api, db);
    expect(rowCount(db)).toBe(0);

    for (const id of [link, text, asset]) {
      expect(await meta(api, id)).toMatchObject(DEFAULTS);
    }
    const { bookmarks: listed } = await api.bookmarks.getBookmarks({});
    expect(listed).toHaveLength(3);
    for (const b of listed) {
      expect(b.metadata).toEqual(await meta(api, b.id));
    }
    expect(rowCount(db)).toBe(0);
  });

  test<CustomTestContext>("an archived bookmark shows archived", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    await api.bookmarks.updateBookmark({ bookmarkId: id, archived: true });
    expect((await meta(api, id)).status).toBe("archived");
  });

  test<CustomTestContext>("every response for the owner has the metadata", async ({
    apiCallers: [api],
  }) => {
    for (const archived of [false, true]) {
      const link = {
        type: BookmarkTypes.LINK as const,
        url: `https://github.com/karakeep-app/repo-${archived}`,
        archived,
      };
      const created = await api.bookmarks.createBookmark(link);
      expect(created.metadata).toMatchObject({
        ...DEFAULTS,
        status: archived ? "archived" : "inbox",
        resourceType: "repository",
        resourceTypeSource: "url",
      });
      expect(created.metadata).toEqual(await meta(api, created.id));

      await set(api, created.id, { status: "try", subject: "Design" });
      const updated = await api.bookmarks.updateBookmark({
        bookmarkId: created.id,
        note: "note",
      });
      expect(updated.metadata).toEqual(await meta(api, created.id));

      // Saved again, by a person and by an import that must not change it
      for (const source of [undefined, "import"] as const) {
        const resaved = await api.bookmarks.createBookmark({ ...link, source });
        expect(resaved.alreadyExists).toBe(true);
        expect(resaved.metadata).toEqual(await meta(api, created.id));
        expect(resaved.metadata?.subject).toBe("Design");
      }
    }
    const text = await api.bookmarks.createBookmark({
      type: BookmarkTypes.TEXT,
      text: "text",
    });
    expect(text.metadata).toEqual(await meta(api, text.id));
  });
});

describe("type and freshness rules", () => {
  test.each([
    ["https://github.com/karakeep-app/karakeep", "repository"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "video"],
    ["https://youtu.be/dQw4w9WgXcQ", "video"],
    ["https://docs.python.org/3/library/re.html", "documentation"],
  ])("%s is a %s", async (url, type) => {
    const context = {} as CustomTestContext;
    await defaultBeforeEach(true)(context);
    const [api] = context.apiCallers;
    expect(await meta(api, await addLink(api, url))).toMatchObject({
      resourceType: type,
      resourceTypeSource: "url",
    });
  });

  test.each([
    "https://github.com/features/actions",
    "https://github.com/karakeep-app",
    "https://notgithub.com/karakeep-app/karakeep",
    "https://github.com.example.com/a/b",
    "https://example.com/?u=https://github.com/a/b",
    "https://example.com/youtube.com/watch?v=dQw4w9WgXcQ",
  ])("%s isn't mistaken for a repository or video", async (url) => {
    const context = {} as CustomTestContext;
    await defaultBeforeEach(true)(context);
    const [api] = context.apiCallers;
    const m = await meta(api, await addLink(api, url));
    expect(["repository", "video"]).not.toContain(m.resourceType);
    expect(m.resourceTypeSource === null).toBe(m.resourceType === null);
  });

  test<CustomTestContext>("the user's type wins and null goes back to automatic", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api, "https://github.com/karakeep-app/karakeep");
    await set(api, id, { resourceType: "tool" });
    expect(await meta(api, id)).toMatchObject({
      resourceType: "tool",
      resourceTypeSource: "user",
    });
    await set(api, id, { resourceType: null });
    expect(await meta(api, id)).toMatchObject({
      resourceType: "repository",
      resourceTypeSource: "url",
    });

    const other = await addLink(api);
    expect(await meta(api, other)).toMatchObject({
      resourceType: null,
      resourceTypeSource: null,
    });
  });

  test<CustomTestContext>("a failed crawl shows broken until the user decides", async ({
    apiCallers: [api],
    db,
  }) => {
    const id = await addLink(api);
    for (const [status, code] of [
      ["failure", 200],
      ["success", 404],
      ["success", 500],
      ["pending", 404],
    ] as const) {
      await setCrawl(db, id, status, code);
      expect(await meta(api, id)).toMatchObject({
        freshness: "broken",
        freshnessSource: "crawl",
      });
    }
    await set(api, id, { freshness: "current" });
    expect(await meta(api, id)).toMatchObject({
      freshness: "current",
      freshnessSource: "user",
    });
    await set(api, id, { freshness: null });
    expect((await meta(api, id)).freshnessSource).toBe("crawl");

    for (const [status, code] of [
      ["success", 200],
      ["pending", 200],
      [null, null],
    ] as const) {
      await setCrawl(db, id, status, code);
      expect(await meta(api, id)).toMatchObject({
        freshness: "uncertain",
        freshnessSource: "default",
      });
    }
  });

  test<CustomTestContext>("age never changes freshness", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    await set(api, id, { freshness: "current", verification: "verified" });
    await api.bookmarks.updateBookmark({ bookmarkId: id, createdAt: PAST });
    expect((await meta(api, id)).freshness).toBe("current");
    const old = await addLink(api);
    await api.bookmarks.updateBookmark({ bookmarkId: old, createdAt: PAST });
    expect((await meta(api, old)).freshness).toBe("uncertain");
  });
});

describe("updating fields", () => {
  test<CustomTestContext>("every value can be stored", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    for (const status of zResourceStatusSchema.options) {
      await set(api, id, { status });
      expect((await meta(api, id)).status).toBe(status);
    }
    for (const resourceType of zResourceTypeSchema.options) {
      await set(api, id, { resourceType });
      expect((await meta(api, id)).resourceType).toBe(resourceType);
    }
    for (const freshness of zFreshnessSchema.options) {
      await set(api, id, { freshness });
      expect(await meta(api, id)).toMatchObject({
        freshness,
        freshnessSource: "user",
      });
    }
    for (const verification of zVerificationSchema.options) {
      await set(api, id, { verification });
      expect((await meta(api, id)).verification).toBe(verification);
    }
  });

  test<CustomTestContext>("a field left out stays, null clears only that field", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    const full = {
      status: "try",
      resourceType: "tool",
      subject: "Design",
      application: "Use it for the canvas",
      freshness: "outdated",
      verification: "failed",
      reviewDueAt: FUTURE,
    } as const;
    await set(api, id, { ...full, markReviewed: true });
    let expected = await meta(api, id);
    expect(expected).toMatchObject(full);
    expect(expected.lastReviewedAt).toBeInstanceOf(Date);
    expect(expected.lastVerifiedAt).toBeInstanceOf(Date);

    for (const [update, change] of [
      [{ status: "active" }, { status: "active" }],
      [
        { resourceType: null },
        { resourceType: null, resourceTypeSource: null },
      ],
      [{ subject: null }, { subject: null }],
      [{ application: null }, { application: null }],
      [
        { freshness: null },
        { freshness: "uncertain", freshnessSource: "default" },
      ],
      [{ reviewDueAt: null }, { reviewDueAt: null }],
      [
        { verification: "unverified" },
        { verification: "unverified", lastVerifiedAt: null },
      ],
      [{ status: "inbox" }, { status: "inbox" }],
    ] as [Update, Partial<ZBookmarkMetadata>][]) {
      await set(api, id, update);
      expected = { ...expected, ...change };
      expect(await meta(api, id)).toEqual(expected);
    }
  });

  test<CustomTestContext>("an update without fields changes nothing", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    await set(api, id, { status: "try", subject: "Design" });
    const before = await meta(api, id);
    await set(api, id, {});
    expect(await meta(api, id)).toEqual(before);
  });

  test<CustomTestContext>("text is trimmed and limited", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    await set(api, id, { subject: "  Design  ", application: "  Try it  " });
    expect(await meta(api, id)).toMatchObject({
      subject: "Design",
      application: "Try it",
    });
    await expect(
      set(api, id, { subject: "x".repeat(MAX_METADATA_SUBJECT_LENGTH + 1) }),
    ).rejects.toThrow();
    await expect(
      set(api, id, {
        application: "x".repeat(MAX_METADATA_APPLICATION_LENGTH + 1),
      }),
    ).rejects.toThrow();
    await expect(
      set(api, id, { status: "nonsense" as never }),
    ).rejects.toThrow();
    expect((await meta(api, id)).subject).toBe("Design");
  });

  test<CustomTestContext>("verification sets and clears its date", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    for (const verification of ["verified", "failed"] as const) {
      const start = Math.floor(Date.now() / 1000) * 1000;
      await set(api, id, { verification });
      expect(
        (await meta(api, id)).lastVerifiedAt!.getTime(),
      ).toBeGreaterThanOrEqual(start);
    }
    await set(api, id, { subject: "x" });
    expect((await meta(api, id)).lastVerifiedAt).not.toBeNull();
    await set(api, id, { verification: "unverified" });
    expect((await meta(api, id)).lastVerifiedAt).toBeNull();
  });

  test<CustomTestContext>("marking as reviewed clears only a past review date", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    await set(api, id, { reviewDueAt: PAST });
    expect((await meta(api, id)).reviewDueAt).toEqual(PAST);
    await set(api, id, { markReviewed: true });
    expect(await meta(api, id)).toMatchObject({
      reviewDueAt: null,
      lastReviewedAt: expect.any(Date),
    });
    await set(api, id, { reviewDueAt: FUTURE });
    await set(api, id, { markReviewed: true });
    expect((await meta(api, id)).reviewDueAt).toEqual(FUTURE);

    // "Reviewed, look again on ..." in one step
    const other = await addLink(api);
    await set(api, other, { reviewDueAt: PAST });
    await set(api, other, { markReviewed: true, reviewDueAt: FUTURE });
    expect((await meta(api, other)).reviewDueAt).toEqual(FUTURE);
  });

  test<CustomTestContext>("the bookmark itself is neither copied nor changed", async ({
    apiCallers: [api],
    db,
  }) => {
    const id = await addLink(api);
    await api.bookmarks.updateBookmark({
      bookmarkId: id,
      title: "Title",
      note: "Note",
      summary: "Summary",
      favourited: true,
    });
    const strip = ({ metadata: _, modifiedAt: __, ...rest }: ZBookmark) => rest;
    const before = strip(await get(api, id));
    await set(api, id, {
      status: "try",
      resourceType: "tool",
      subject: "Design",
      application: "x",
      freshness: "current",
      verification: "verified",
      markReviewed: true,
    });
    expect(strip(await get(api, id))).toEqual(before);
    expect(await db.select().from(bookmarks)).toHaveLength(1);
    expect(rowCount(db)).toBe(1);
  });
});

describe("status and archived", () => {
  const stored = [null, ...zStoredResourceStatusSchema.options];

  test<CustomTestContext>("an old client's archive toggle keeps the earlier status", async ({
    apiCallers: [api],
  }) => {
    for (const status of stored) {
      const id = await addLink(api);
      if (status) {
        await set(api, id, { status });
      }
      const archived = await api.bookmarks.updateBookmark({
        bookmarkId: id,
        archived: true,
      });
      expect(archived.metadata?.status).toBe("archived");
      const restored = await api.bookmarks.updateBookmark({
        bookmarkId: id,
        archived: false,
      });
      expect(restored.metadata?.status).toBe(status ?? "inbox");
      expect((await meta(api, id)).status).toBe(status ?? "inbox");
    }
  });

  test<CustomTestContext>("status archived is the archive flag and keeps the earlier status", async ({
    apiCallers: [api],
  }) => {
    for (const status of stored) {
      const id = await addLink(api);
      if (status) {
        await set(api, id, { status });
      }
      await set(api, id, { status: "archived" });
      const b = await get(api, id);
      expect(b.archived).toBe(true);
      expect(b.metadata?.status).toBe("archived");
      await api.bookmarks.updateBookmark({ bookmarkId: id, archived: false });
      expect((await meta(api, id)).status).toBe(status ?? "inbox");
    }
  });

  test<CustomTestContext>("any other status unarchives", async ({
    apiCallers: [api],
  }) => {
    for (const status of [
      "inbox",
      ...zStoredResourceStatusSchema.options,
    ] as const) {
      const id = await addLink(api);
      await set(api, id, { status: "reference" });
      await api.bookmarks.updateBookmark({ bookmarkId: id, archived: true });
      await set(api, id, { status });
      const b = await get(api, id);
      expect(b.archived).toBe(false);
      expect(b.metadata?.status).toBe(status);
    }
  });

  test<CustomTestContext>("other metadata doesn't unarchive", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    await set(api, id, { status: "try" });
    await set(api, id, { status: "archived" });
    await set(api, id, { subject: "Design", markReviewed: true });
    expect((await get(api, id)).archived).toBe(true);
  });

  test<CustomTestContext>("re-saving an archived link brings the earlier status back", async ({
    apiCallers: [api],
  }) => {
    const url = "https://example.com/resaved";
    const id = await addLink(api, url);
    await set(api, id, { status: "try", subject: "Design" });
    await set(api, id, { status: "archived" });
    const resaved = await api.bookmarks.createBookmark({
      type: BookmarkTypes.LINK,
      url,
    });
    expect(resaved).toMatchObject({
      id,
      alreadyExists: true,
      archived: false,
    });
    expect(await meta(api, id)).toMatchObject({
      status: "try",
      subject: "Design",
    });
    // The response is what clients put in their cache.
    expect(resaved.metadata?.status).toBe("try");
  });

  describe("side effects", () => {
    const webhookEnqueue = vi.fn();

    async function setUp(api: APICallerType) {
      // Imported late, so that testUtils mocks the module first.
      const { WebhookQueue } = await import("@karakeep/shared-server");
      vi.spyOn(WebhookQueue, "enqueue").mockImplementation(webhookEnqueue);
      const tag = await api.tags.create({ name: "done" });
      await api.rules.create({
        name: "on archive",
        description: null,
        enabled: true,
        event: { type: "archived" },
        condition: { type: "alwaysTrue" },
        actions: [{ type: "addTag", tagId: tag.id }],
      });
      await api.webhooks.create({
        url: "https://example.com/hook",
        events: ["edited"],
      });
    }

    // The rule, reindex and webhook jobs an action enqueues, by bookmark.
    async function jobs(
      ids: string[],
      act: () => Promise<unknown>,
    ): Promise<unknown[][]> {
      const { ruleEngineEnqueue, triggerSearchReindex } = getTestQueueMocks();
      const mocks = [ruleEngineEnqueue, triggerSearchReindex, webhookEnqueue];
      mocks.forEach((m) => m.mockClear());
      await act();
      return ids.map((id) =>
        mocks.map((m) =>
          m.mock.calls
            .map((c) => JSON.stringify(c))
            .filter((c) => c.includes(id))
            .map((c) => c.replaceAll(id, "ID")),
        ),
      );
    }

    test<CustomTestContext>("archiving does the same as updateBookmark, single and in bulk", async ({
      apiCallers: [api],
    }) => {
      await setUp(api);
      const [a, b, c] = [
        await addLink(api),
        await addLink(api),
        await addLink(api),
      ];

      const [archive] = await jobs([a], () =>
        api.bookmarks.updateBookmark({ bookmarkId: a, archived: true }),
      );
      expect(archive.map((calls) => (calls as string[]).length)).toEqual([
        1, 1, 1,
      ]);
      expect(
        await jobs([b, c], () => set(api, [b, c], { status: "archived" })),
      ).toEqual([archive, archive]);

      const [unarchive] = await jobs([a], () =>
        api.bookmarks.updateBookmark({ bookmarkId: a, archived: false }),
      );
      expect(unarchive.map((calls) => (calls as string[]).length)).toEqual([
        0, 1, 1,
      ]);
      expect(await jobs([b], () => set(api, b, { status: "try" }))).toEqual([
        unarchive,
      ]);
    });

    test<CustomTestContext>("metadata alone enqueues nothing and isn't an edit of the bookmark", async ({
      apiCallers: [api],
    }) => {
      await setUp(api);
      const id = await addLink(api);
      const before = await get(api, id);
      const [calls] = await jobs([id], () =>
        set(api, id, {
          status: "try",
          subject: "Design",
          resourceType: "tool",
          freshness: "current",
          verification: "verified",
          markReviewed: true,
        }),
      );
      expect(calls).toEqual([[], [], []]);
      expect((await get(api, id)).modifiedAt).toEqual(before.modifiedAt);
    });

    test<CustomTestContext>("a rejected bulk update enqueues nothing", async ({
      apiCallers: [api, other],
    }) => {
      await setUp(api);
      const [mine, theirs] = [await addLink(api), await addLink(other)];
      const calls = await jobs([mine, theirs], () =>
        expect(
          set(api, [mine, theirs], { status: "archived" }),
        ).rejects.toThrow(),
      );
      expect(calls).toEqual([
        [[], [], []],
        [[], [], []],
      ]);
    });
  });
});

describe("bulk update", () => {
  test<CustomTestContext>("updates each bookmark, whether it has a row or not", async ({
    apiCallers: [api],
    db,
  }) => {
    const a = await addLink(api);
    const b = await addText(api);
    const c = await addLink(api);
    await set(api, a, { subject: "Mine", status: "reference" });
    await set(api, [a, b], { status: "try", reviewDueAt: FUTURE });
    expect(await meta(api, a)).toMatchObject({
      status: "try",
      subject: "Mine",
    });
    expect(await meta(api, b)).toMatchObject({ status: "try", subject: null });
    expect(await meta(api, c)).toMatchObject(DEFAULTS);
    expect(rowCount(db)).toBe(2);
  });

  test<CustomTestContext>("a foreign or unknown id fails the whole call", async ({
    apiCallers: [api, other],
    db,
  }) => {
    const mine = await addLink(api);
    const theirs = await addLink(other);
    for (const bad of [theirs, "does-not-exist"]) {
      for (const ids of [
        [mine, bad],
        [bad, mine],
      ]) {
        await expect(
          set(api, ids, { status: "archived", subject: "Taken" }),
        ).rejects.toThrow();
      }
    }
    expect(rowCount(db)).toBe(0);
    expect((await get(api, mine)).archived).toBe(false);
    expect((await get(other, theirs)).archived).toBe(false);
  });

  test<CustomTestContext>("duplicates count once and an empty list is rejected", async ({
    apiCallers: [api],
    db,
  }) => {
    const id = await addLink(api);
    await set(api, [id, id], { status: "active" });
    expect((await meta(api, id)).status).toBe("active");
    expect(rowCount(db)).toBe(1);
    await expect(set(api, [], { status: "active" })).rejects.toThrow();
  });

  test<CustomTestContext>("accepts the limit and rejects one more", async ({
    apiCallers: [api],
    db,
  }) => {
    const userId = (await api.users.whoami()).id;
    const ids = Array.from(
      { length: MAX_METADATA_BULK_UPDATE + 1 },
      (_, i) => `bulk-${i}`,
    );
    db.transaction((tx) => {
      for (const id of ids) {
        tx.insert(bookmarks)
          .values({ id, userId, type: BookmarkTypes.TEXT })
          .run();
        tx.insert(bookmarkTexts).values({ id, text: id }).run();
      }
    });
    await expect(set(api, ids, { status: "try" })).rejects.toThrow();
    expect(rowCount(db)).toBe(0);
    await set(api, ids.slice(1), { status: "archived", subject: "Bulk" });
    expect(rowCount(db)).toBe(MAX_METADATA_BULK_UPDATE);
    const archived = await db
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.archived, true));
    expect(archived).toHaveLength(MAX_METADATA_BULK_UPDATE);
  });
});

describe("AI suggestions", () => {
  const suggestions = {
    resourceType: "article",
    subject: "AI subject",
    application: "AI application",
  } as const;

  test<CustomTestContext>("are shown as suggestions, never as values", async ({
    apiCallers: [api],
    db,
  }) => {
    const id = await addLink(api);
    const before = await meta(api, id);
    await suggest(db, id, suggestions);
    expect(await meta(api, id)).toEqual({ ...before, suggestions });
    expect(await subjects(api)).not.toContainEqual(
      expect.stringContaining("AI subject"),
    );
    expect(await bySmartList(api, "type:article")).toEqual([]);
    expect(await bySmartList(api, `subject:"AI subject"`)).toEqual([]);
  });

  test<CustomTestContext>("never change what the user set or cleared", async ({
    apiCallers: [api],
    db,
  }) => {
    const id = await addLink(api);
    await suggest(db, id, suggestions);
    await set(api, id, {
      status: "try",
      resourceType: "tool",
      subject: "Mine",
      application: null,
      freshness: "current",
      verification: "verified",
      reviewDueAt: FUTURE,
      markReviewed: true,
    });
    const { suggestions: _, ...mine } = await meta(api, id);
    const newer = { ...suggestions, subject: "Newer" };
    await suggest(db, id, newer);
    expect(await meta(api, id)).toEqual({ ...mine, suggestions: newer });
  });

  test<CustomTestContext>("can't set verification or any other user field", async ({
    apiCallers: [api],
    db,
  }) => {
    const id = await addLink(api);
    const before = await meta(api, id);
    await suggest(db, id, {
      ...suggestions,
      verification: "verified",
      status: "active",
      freshness: "current",
      lastVerifiedAt: new Date(),
    } as ZMetadataSuggestions);
    expect(await meta(api, id)).toEqual({ ...before, suggestions });
  });

  test<CustomTestContext>("clients can't write suggestions", async ({
    apiCallers: [api],
  }) => {
    const id = await addLink(api);
    await api.bookmarkMetadata
      .update({
        bookmarkIds: [id],
        subject: "Mine",
        suggestions,
        aiSuggestions: suggestions,
        lastVerifiedAt: PAST,
      } as ZUpdateBookmarkMetadataRequest)
      .catch(() => undefined);
    expect(await meta(api, id)).toMatchObject({
      suggestions: null,
      lastVerifiedAt: null,
    });
  });
});

describe("bad stored values", () => {
  test<CustomTestContext>("fall back to the default without breaking the others", async ({
    apiCallers: [api],
    db,
  }) => {
    for (const [column, value, expected] of [
      ["status", "someday", { status: "inbox" }],
      ["status", "archived", { status: "inbox" }],
      ["status", "", { status: "inbox" }],
      ["resourceType", "podcast", { resourceType: null }],
      ["freshness", "stale", { freshness: "uncertain" }],
      ["verification", "maybe", { verification: "unverified" }],
      ["aiSuggestions", "not json", { suggestions: null }],
      ["aiSuggestions", "[1]", {}],
      ["aiSuggestions", `{"resourceType":"podcast"}`, {}],
      ["aiSuggestions", `{"subject":5}`, {}],
      ["reviewDueAt", "soon", { reviewDueAt: null }],
      ["lastReviewedAt", "soon", { lastReviewedAt: null }],
      ["lastVerifiedAt", "soon", { lastVerifiedAt: null }],
    ] as const) {
      const id = await addLink(api);
      await set(api, id, { subject: "Kept", application: "Kept too" });
      rawSet(db, id, column, value);
      const label = `${column} = ${value}`;
      const loaded = await meta(api, id).catch((e: unknown) => String(e));
      expect(loaded, label).toMatchObject({
        subject: "Kept",
        application: "Kept too",
        ...expected,
      });
    }
    const { bookmarks: listed } = await api.bookmarks.getBookmarks({
      limit: 100,
    });
    expect(listed).toHaveLength(13);
  });
});

describe("privacy", () => {
  // Every field set, with text that can't come from anywhere else.
  async function addPrivate(owner: APICallerType, db: TestDB) {
    const id = await addLink(owner);
    await set(owner, id, {
      status: "try",
      resourceType: "workflow",
      subject: "SecretSubject",
      application: "SecretApplication",
      freshness: "outdated",
      verification: "verified",
      reviewDueAt: FUTURE,
      markReviewed: true,
    });
    await suggest(db, id, {
      subject: "SecretSuggestedSubject",
      application: "SecretSuggestedApplication",
    });
    return id;
  }

  function expectPrivate(response: unknown) {
    const text = JSON.stringify(response);
    for (const leak of [
      "Secret",
      "metadata",
      "workflow",
      "outdated",
      "verified",
      "lastReviewedAt",
      "reviewDueAt",
      "suggestions",
      FUTURE.toISOString(),
    ]) {
      expect(text).not.toContain(leak);
    }
  }

  test<CustomTestContext>("collaborators neither see nor change metadata", async ({
    apiCallers: [owner, viewer, editor],
    db,
  }) => {
    const id = await addPrivate(owner, db);
    const before = await meta(owner, id);
    for (const [api, role] of [
      [viewer, "viewer"],
      [editor, "editor"],
    ] as const) {
      const listId = await share(owner, api, id, role);
      const page = await api.bookmarks.getBookmarks({ listId });
      expect(page.bookmarks).toHaveLength(1);
      expectPrivate(page);
      expectPrivate(await get(api, id));
      expect(await subjects(api)).toEqual([]);
      await expect(
        set(api, id, { subject: "Theirs", status: "archived" }),
      ).rejects.toThrow();
      // The owner still sees it through the same shared list.
      const mine = await owner.bookmarks.getBookmarks({ listId });
      expect(mine.bookmarks[0].metadata).toEqual(before);
    }
  });

  test<CustomTestContext>("public lists don't contain metadata", async ({
    apiCallers: [owner],
    unauthedAPICaller,
    db,
  }) => {
    const id = await addPrivate(owner, db);
    const { id: listId } = await owner.lists.create({
      name: "Public",
      icon: "x",
      type: "manual",
    });
    await owner.lists.addToList({ listId, bookmarkId: id });
    await owner.lists.edit({ listId, public: true });
    const view =
      await unauthedAPICaller.publicBookmarks.getPublicBookmarksInList({
        listId,
      });
    expect(view.bookmarks.map((b) => b.id)).toEqual([id]);
    expectPrivate(view);
  });

  test<CustomTestContext>("search doesn't tell a collaborator the owner's values", async ({
    apiCallers: [owner, viewer],
    db,
  }) => {
    const id = await addPrivate(owner, db);
    await share(owner, viewer, id, "viewer");
    for (const query of [
      "status:try",
      "type:workflow",
      "freshness:outdated",
      "verification:verified",
      "subject:SecretSubject",
    ]) {
      expect(await bySearch(owner, query), query).toEqual([id]);
      expect(await bySearch(viewer, query), query).toEqual([]);
      expect(await bySmartList(viewer, query), query).toEqual([]);
    }
  });

  test<CustomTestContext>("subjects are distinct and the caller's own", async ({
    apiCallers: [api, other],
  }) => {
    const [a, b, c, d] = [
      await addLink(api),
      await addLink(api),
      await addLink(api),
      await addLink(api),
    ];
    await set(api, [a, b], { subject: "Design" });
    await set(api, c, { subject: "AI" });
    await set(api, d, { subject: "   " });
    await set(other, await addLink(other), { subject: "Other" });
    const own = await subjects(api);
    expect(own).toHaveLength(2);
    expect([...own].sort()).toEqual(["AI", "Design"]);
  });

  test<CustomTestContext>("API keys need the bookmarks scope", async ({
    apiCallers: [api],
    unauthedAPICaller,
    db,
  }) => {
    const { id: userId } = await api.users.whoami();
    const withScopes = (...scopes: ZApiKeyScope[]) =>
      getApiCaller(db, userId, undefined, "user", {
        type: "apiKey",
        keyId: "key",
        scopes,
      });
    const id = await addLink(api);

    await set(withScopes("bookmarks:readwrite"), id, { subject: "A" });
    await set(withScopes("fullaccess"), id, { subject: "B" });
    const read = withScopes("bookmarks:read");
    expect(await subjects(read)).toEqual(["B"]);
    expect((await meta(read, id)).subject).toBe("B");
    await expect(set(read, id, { subject: "C" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const wrong = withScopes("lists:readwrite", "tags:readwrite");
    await expect(set(wrong, id, { subject: "C" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(subjects(wrong)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      set(unauthedAPICaller, id, { subject: "C" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect((await meta(api, id)).subject).toBe("B");
  });
});

describe("deletion", () => {
  test<CustomTestContext>("removes the metadata with the bookmark or the user", async ({
    apiCallers: [api],
    db,
  }) => {
    db.run(sql`PRAGMA foreign_keys = ON`);
    const [a, b] = [await addLink(api), await addLink(api)];
    await set(api, [a, b], { status: "try" });
    await api.bookmarks.deleteBookmark({ bookmarkId: a });
    expect(rowCount(db)).toBe(1);
    expect((await meta(api, b)).status).toBe("try");
    await db.delete(users).where(eq(users.id, (await api.users.whoami()).id));
    expect(rowCount(db)).toBe(0);
  });
});

describe("filters agree with what is shown", () => {
  const URLS = [
    "https://github.com/karakeep-app/karakeep",
    "https://github.com/karakeep-app/karakeep/",
    "https://github.com/karakeep-app/karakeep/issues/1",
    "https://GitHub.com/Karakeep-App/Karakeep?tab=readme#top",
    "https://www.github.com/karakeep-app/karakeep",
    "http://github.com/karakeep-app/karakeep",
    "https://github.com:443/karakeep-app/karakeep",
    "https://user@github.com/karakeep-app/karakeep",
    "https://github.com/features/actions",
    "https://github.com/Features/actions",
    "https://github.com/karakeep-app",
    "https://github.com",
    "https://gist.github.com/a/b",
    "https://github.com.example.com/a/b",
    "https://notgithub.com/a/b",
    "https://example.com/?u=https://github.com/a/b",
    "https://example.com/https://github.com/a/b",
    "https://example.com#https://github.com/a/b",
    "https://gitlab.com/group/project",
    "https://codeberg.org/a/b",
    "https://www.npmjs.com/package/zod",
    "https://pypi.org/project/requests/",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1",
    "https://www.youtube.com/watch?list=x&v=dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/@channel",
    "https://www.youtube.com/",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://youtu.be/",
    "https://vimeo.com/123456",
    "https://vimeo.com/about",
    "https://www.tiktok.com/@a/video/123",
    "https://www.instagram.com/reel/abc/",
    "https://www.loom.com/share/abc",
    "https://docs.python.org/3/",
    "https://developer.mozilla.org/en-US/docs/Web",
    "https://mydocs.example.com/x",
    "https://example.com/docs/start",
    "https://example.com/docs",
    "https://example.com/docsify",
    "https://foo.readthedocs.io/en/latest/",
    "https://arxiv.org/abs/1706.03762",
    "https://arxiv.org/pdf/1706.03762.pdf",
    "https://arxiv.org/list/cs.AI/recent",
    "https://doi.org/10.1000/182",
    "https://medium.com/@a/post-1",
    "https://dribbble.com/shots/1",
    "https://en.wikipedia.org/wiki/Test_100%25",
    "https://example.com/a_b%20c",
    "https://xn--bcher-kva.example/docs/",
    "https://example.com/VIDEO/1",
  ];

  // A mix of every value, every URL form, missing rows and bad values.
  async function populate(api: APICallerType, db: TestDB) {
    for (const url of URLS) {
      await addLink(api, url);
    }
    await addText(api);
    await addAsset(api, db);
    const sourced = await addText(api);
    await db
      .update(bookmarkTexts)
      .set({ sourceUrl: URLS[0] })
      .where(eq(bookmarkTexts.id, sourced));

    const rowed = async (update: Update, create = addLink) => {
      const id = await create(api);
      await set(api, id, update);
      return id;
    };
    for (const status of zResourceStatusSchema.options) {
      await rowed({ status });
      await rowed({ status }, addText);
      const archived = await rowed({ status });
      await api.bookmarks.updateBookmark({
        bookmarkId: archived,
        archived: true,
      });
    }
    for (const resourceType of zResourceTypeSchema.options) {
      await rowed({ resourceType });
      await rowed({ resourceType }, (a) =>
        addLink(a, `https://github.com/owner/repo-${resourceType}`),
      );
    }
    for (const [crawl, code] of [
      ["failure", 200],
      ["failure", null],
      ["success", 200],
      ["success", 299],
      ["success", 300],
      ["success", 404],
      ["success", 199],
      ["success", 0],
      ["success", null],
      ["pending", 200],
      ["pending", 500],
      [null, null],
      [null, 404],
    ] as const) {
      await setCrawl(db, await addLink(api), crawl, code);
      await setCrawl(db, await rowed({ subject: "row" }), crawl, code);
      for (const freshness of zFreshnessSchema.options) {
        await setCrawl(db, await rowed({ freshness }), crawl, code);
      }
    }
    for (const verification of zVerificationSchema.options) {
      await rowed({ verification });
    }
    for (const [column, value] of [
      ["status", "someday"],
      ["status", ""],
      ["status", "archived"],
      ["status", "inbox"],
      ["resourceType", "podcast"],
      ["resourceType", ""],
      ["freshness", "stale"],
      ["verification", "maybe"],
    ]) {
      rawSet(db, await rowed({ subject: "bad" }), column, value);
      const broken = await rowed({ subject: "bad" }, (a) =>
        addLink(a, `https://github.com/bad/${column}-${value}`),
      );
      await setCrawl(db, broken, "failure", 500);
      rawSet(db, broken, column, value);
    }
  }

  async function shown(api: APICallerType) {
    const all: ZBookmark[] = [];
    await allPages(async (cursor) => {
      const page = await api.bookmarks.getBookmarks({ limit: 100, cursor });
      all.push(...page.bookmarks);
      return page;
    });
    return all;
  }

  test<CustomTestContext>("for every value, positive and negative", async ({
    apiCallers: [api, other],
    db,
  }) => {
    await populate(api, db);
    await set(other, await addLink(other), {
      status: "try",
      resourceType: "tool",
    });
    const all = await shown(api);
    const describeIds = (ids: string[]) =>
      ids
        .map((id) => {
          const b = all.find((x) => x.id === id);
          const url = b?.content.type === "link" ? b.content.url : "";
          return `${id} ${url} ${JSON.stringify(b?.metadata)}`;
        })
        .sort();
    const mismatches: string[] = [];
    const verify = async (
      term: string,
      matches: (m: ZBookmarkMetadata) => boolean,
    ) => {
      for (const negate of [false, true]) {
        const query = `${negate ? "-" : ""}${term}`;
        const expected = all
          .filter((b) => matches(b.metadata!) !== negate)
          .map((b) => b.id);
        for (const run of [bySmartList, bySearch]) {
          const found = await run(api, query);
          const missing = expected.filter((id) => !found.includes(id));
          const extra = found.filter((id) => !expected.includes(id));
          if (missing.length || extra.length) {
            mismatches.push(
              `${run.name} ${query}\n missing ${describeIds(missing).join("\n   ")}\n extra ${describeIds(extra).join("\n   ")}`,
            );
          }
          expect(new Set(found).size, `${query} repeats`).toBe(found.length);
        }
      }
    };
    for (const v of zResourceStatusSchema.options) {
      await verify(`status:${v}`, (m) => m.status === v);
    }
    for (const v of zResourceTypeSchema.options) {
      await verify(`type:${v}`, (m) => m.resourceType === v);
    }
    for (const v of zFreshnessSchema.options) {
      await verify(`freshness:${v}`, (m) => m.freshness === v);
    }
    for (const v of zVerificationSchema.options) {
      await verify(`verification:${v}`, (m) => m.verification === v);
    }
    expect(mismatches).toEqual([]);
  }, 120_000);

  test<CustomTestContext>("subject and review date", async ({
    apiCallers: [api],
  }) => {
    const none = await addLink(api);
    const design = await addLink(api);
    const spaced = await addLink(api);
    const percent = await addLink(api);
    await set(api, design, { subject: "Design", reviewDueAt: PAST });
    await set(api, spaced, {
      subject: "Machine learning",
      reviewDueAt: FUTURE,
    });
    await set(api, percent, { subject: "100% wool" });
    // Archived bookmarks are never due for review.
    const archived = await addLink(api);
    await set(api, archived, { status: "archived", reviewDueAt: PAST });
    const all = [none, design, spaced, percent, archived];
    const both = async (query: string, expected: string[]) => {
      for (const run of [bySmartList, bySearch]) {
        expect((await run(api, query)).sort(), query).toEqual(
          [...expected].sort(),
        );
        expect((await run(api, `-${query}`)).sort(), `-${query}`).toEqual(
          all.filter((id) => !expected.includes(id)).sort(),
        );
      }
    };
    await both("subject:Design", [design]);
    await both("subject:design", [design]);
    await both(`subject:"machine learning"`, [spaced]);
    await both(`subject:"100% wool"`, [percent]);
    await both("subject:nothing", []);
    await both("is:reviewdue", [design]);
  });

  test<CustomTestContext>("terms combine with each other and nested lists", async ({
    apiCallers: [api],
  }) => {
    const a = await addLink(api, "https://github.com/a/b");
    const b = await addLink(api, "https://github.com/c/d");
    const c = await addText(api);
    await set(api, a, { status: "try" });
    await set(api, c, { status: "try" });
    expect(await bySmartList(api, "status:try type:repository")).toEqual([a]);
    expect(
      (await bySmartList(api, "status:try or type:repository")).sort(),
    ).toEqual([a, b, c].sort());
    expect(await bySmartList(api, "-status:try type:repository")).toEqual([b]);
    await api.lists.create({
      name: "Trying",
      icon: "x",
      type: "smart",
      query: "status:try",
    });
    expect(await bySmartList(api, "-list:Trying")).toEqual([b]);
    expect(await bySmartList(api, "list:Trying -type:repository")).toEqual([c]);
    // An unknown value isn't silently read as a filter that matches all.
    await expect(bySmartList(api, "status:nonsense")).rejects.toThrow();
  });
});

describe("pagination", () => {
  test<CustomTestContext>("neither drops nor repeats bookmarks", async ({
    apiCallers: [api],
    db,
  }) => {
    const { id: userId } = await api.users.whoami();
    const ids = Array.from({ length: 53 }, (_, i) => `page-${i}`);
    for (const [i, id] of ids.entries()) {
      await db.insert(bookmarks).values({
        id,
        userId,
        type: BookmarkTypes.LINK,
        // Long runs of equal dates, so pages split inside them
        createdAt: new Date(PAST.getTime() + Math.floor(i / 20) * 1000),
      });
      await db.insert(bookmarkLinks).values({
        id,
        url: i % 2 ? `https://github.com/o/r${i}` : `https://example.com/${i}`,
      });
    }
    // Rows, rows without a status, tags and missing rows mixed
    await set(
      api,
      ids.filter((_, i) => i % 3 === 0),
      { status: "try" },
    );
    await set(
      api,
      ids.filter((_, i) => i % 5 === 0),
      { subject: "x" },
    );
    for (const id of ids.slice(0, 10)) {
      await api.bookmarks.updateTags({
        bookmarkId: id,
        attach: [{ tagName: "one" }, { tagName: "two" }],
        detach: [],
      });
    }

    for (const sortOrder of ["asc", "desc"] as const) {
      const found = await allPages((cursor) =>
        api.bookmarks.getBookmarks({ limit: 7, sortOrder, cursor }),
      );
      expect(found).toHaveLength(ids.length);
      expect(new Set(found)).toEqual(new Set(ids));
    }
    for (const [query, expected] of [
      ["status:inbox", ids.filter((_, i) => i % 3 !== 0)],
      ["status:try", ids.filter((_, i) => i % 3 === 0)],
      ["type:repository", ids.filter((_, i) => i % 2 === 1)],
      [
        "-type:repository freshness:uncertain",
        ids.filter((_, i) => i % 2 === 0),
      ],
    ] as const) {
      for (const run of [bySmartList, bySearch]) {
        const found = await run(api, query, 4);
        expect(found, query).toHaveLength(expected.length);
        expect(new Set(found), query).toEqual(new Set(expected));
      }
    }
  });
});
