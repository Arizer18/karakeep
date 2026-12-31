import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  bookmarkLinks,
  bookmarkMetadata,
  bookmarks,
  users,
} from "@karakeep/db/schema";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

// First, as it mocks the queues that the modules below use.
import type { APICallerType, CustomTestContext, TestDB } from "../testUtils";
import {
  defaultBeforeEach,
  getApiCaller,
  getTestQueueMocks,
} from "../testUtils";

import * as ruleEvents from "../lib/ruleEvents";
import { saveAiSuggestions } from "../models/bookmarkMetadata";
import { WebhooksService } from "../models/webhooks.service";

beforeEach<CustomTestContext>(defaultBeforeEach(true));

const DEFAULTS = {
  status: "inbox",
  resourceType: null,
  resourceTypeSource: null,
  subject: null,
  application: null,
  freshness: "uncertain",
  freshnessSource: "default",
  verification: "unverified",
  lastReviewedAt: null,
  lastVerifiedAt: null,
  reviewDueAt: null,
  suggestions: null,
};

const PAST = new Date("2020-01-01T00:00:00Z");
const FUTURE = new Date("2100-01-01T00:00:00Z");

async function addLink(api: APICallerType, url = "https://example.com") {
  return (await api.bookmarks.createBookmark({ type: BookmarkTypes.LINK, url }))
    .id;
}

async function getMetadata(api: APICallerType, bookmarkId: string) {
  return (await api.bookmarks.getBookmark({ bookmarkId })).metadata;
}

function rowOf(db: TestDB, bookmarkId: string) {
  return db
    .select()
    .from(bookmarkMetadata)
    .where(eq(bookmarkMetadata.bookmarkId, bookmarkId))
    .get();
}

describe("reading", () => {
  test<CustomTestContext>("defaults without a row, in every read path", async ({
    apiCallers,
    db,
  }) => {
    const api = apiCallers[0];
    const id = await addLink(api);
    expect(rowOf(db, id)).toBeUndefined();

    for (const includeContent of [false, true]) {
      const one = await api.bookmarks.getBookmark({
        bookmarkId: id,
        includeContent,
      });
      expect(one.metadata).toEqual(DEFAULTS);
      const page = await api.bookmarks.getBookmarks({ includeContent });
      expect(page.bookmarks.map((b) => b.metadata)).toEqual([DEFAULTS]);
    }
  });

  test<CustomTestContext>("a new bookmark comes with it", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const inputs = [
      { type: BookmarkTypes.LINK, url: "https://github.com/a/b" },
      { type: BookmarkTypes.LINK, url: "https://example.com", archived: true },
      { type: BookmarkTypes.TEXT, text: "Hello" },
    ] as const;
    const created = [];
    for (const input of inputs) {
      const bookmark = await api.bookmarks.createBookmark(input);
      expect(bookmark.metadata).toEqual(await getMetadata(api, bookmark.id));
      created.push(bookmark.metadata);
    }
    expect(created).toEqual([
      { ...DEFAULTS, resourceType: "repository", resourceTypeSource: "url" },
      { ...DEFAULTS, status: "archived" },
      { ...DEFAULTS, resourceType: "note", resourceTypeSource: "url" },
    ]);
  });

  test<CustomTestContext>("pages stay whole when only some bookmarks have a row", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) {
      ids.push(await addLink(api, `https://example.com/${i}`));
    }
    await api.bookmarkMetadata.update({
      bookmarkIds: ids.filter((_, i) => i % 2 === 0),
      status: "try",
    });

    const seen: [string, string | undefined][] = [];
    let cursor: Awaited<
      ReturnType<typeof api.bookmarks.getBookmarks>
    >["nextCursor"] = null;
    do {
      const page = await api.bookmarks.getBookmarks({ limit: 3, cursor });
      seen.push(
        ...page.bookmarks.map(
          (b) => [b.id, b.metadata?.status] as [string, string | undefined],
        ),
      );
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(7);
    expect(Object.fromEntries(seen)).toEqual(
      Object.fromEntries(
        ids.map((id, i) => [id, i % 2 === 0 ? "try" : "inbox"]),
      ),
    );
  });

  test<CustomTestContext>("bad stored values don't break a read", async ({
    apiCallers,
    db,
  }) => {
    const api = apiCallers[0];
    const id = await addLink(api);
    await api.bookmarkMetadata.update({ bookmarkIds: [id], status: "try" });
    db.run(
      sql`UPDATE ${bookmarkMetadata} SET status = 'x', resourceType = 'x', freshness = 'x', verification = 'x', lastReviewedAt = 'soon', lastVerifiedAt = 'soon', reviewDueAt = 'soon', aiSuggestions = '{', aiSuggestedAt = 'soon', modifiedAt = 'soon'`,
    );
    expect(await getMetadata(api, id)).toEqual(DEFAULTS);
    const page = await api.bookmarks.getBookmarks({});
    expect(page.bookmarks[0].metadata).toEqual(DEFAULTS);
  });

  test<CustomTestContext>("only the owner gets it", async ({ apiCallers }) => {
    const [owner, collaborator] = apiCallers;
    const id = await addLink(owner);
    const list = await owner.lists.create({
      name: "Shared",
      icon: "x",
      type: "manual",
    });
    await owner.lists.addToList({ listId: list.id, bookmarkId: id });
    await owner.bookmarkMetadata.update({
      bookmarkIds: [id],
      subject: "Private",
    });
    const { invitationId } = await owner.lists.addCollaborator({
      listId: list.id,
      email: (await collaborator.users.whoami()).email!,
      role: "editor",
    });
    await collaborator.lists.acceptInvitation({ invitationId });

    const one = await collaborator.bookmarks.getBookmark({ bookmarkId: id });
    expect(one).not.toHaveProperty("metadata");
    const page = await collaborator.bookmarks.getBookmarks({
      listId: list.id,
    });
    expect(page.bookmarks).toHaveLength(1);
    expect(page.bookmarks[0]).not.toHaveProperty("metadata");
    await expect(
      collaborator.bookmarkMetadata.update({
        bookmarkIds: [id],
        subject: "Mine",
      }),
    ).rejects.toThrow(/not found/i);

    await owner.lists.edit({ listId: list.id, public: true });
    const publicList =
      await collaborator.publicBookmarks.getPublicBookmarksInList({
        listId: list.id,
      });
    expect(publicList.bookmarks).toHaveLength(1);
    expect(JSON.stringify(publicList)).not.toContain("Private");
  });
});

describe("update", () => {
  test<CustomTestContext>("writes what is given and keeps the rest", async ({
    apiCallers,
    db,
  }) => {
    const api = apiCallers[0];
    const id = await addLink(api, "https://github.com/a/b");
    const { id: userId } = await api.users.whoami();
    await api.bookmarkMetadata.update({
      bookmarkIds: [id],
      status: "active",
      resourceType: "tool",
      subject: " Design ",
      application: "Landing pages",
      freshness: "current",
      verification: "verified",
      reviewDueAt: FUTURE,
    });
    expect(rowOf(db, id)?.userId).toBe(userId);
    const first = await getMetadata(api, id);
    expect(first).toMatchObject({
      status: "active",
      resourceType: "tool",
      resourceTypeSource: "user",
      subject: "Design",
      application: "Landing pages",
      freshness: "current",
      freshnessSource: "user",
      verification: "verified",
      lastVerifiedAt: expect.any(Date),
      lastReviewedAt: null,
      reviewDueAt: FUTURE,
    });

    await api.bookmarkMetadata.update({ bookmarkIds: [id], subject: "" });
    expect(await getMetadata(api, id)).toEqual({ ...first, subject: null });

    await api.bookmarkMetadata.update({
      bookmarkIds: [id],
      status: "inbox",
      resourceType: null,
      application: null,
      freshness: null,
      verification: "unverified",
      reviewDueAt: null,
    });
    expect(await getMetadata(api, id)).toEqual({
      ...DEFAULTS,
      resourceType: "repository",
      resourceTypeSource: "url",
    });
  });

  test<CustomTestContext>("a review clears only a date that has passed", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const id = await addLink(api);
    const review = async (reviewDueAt?: Date) => {
      await api.bookmarkMetadata.update({
        bookmarkIds: [id],
        markReviewed: true,
        reviewDueAt,
      });
      const metadata = await getMetadata(api, id);
      expect(metadata?.lastReviewedAt).toBeInstanceOf(Date);
      return metadata?.reviewDueAt;
    };
    expect(await review()).toBeNull();
    await api.bookmarkMetadata.update({
      bookmarkIds: [id],
      reviewDueAt: PAST,
    });
    expect(await review()).toBeNull();
    expect(await review(FUTURE)).toEqual(FUTURE);
    expect(await review()).toEqual(FUTURE);
  });

  test<CustomTestContext>("is all or nothing across owners", async ({
    apiCallers,
    db,
  }) => {
    const mine = await addLink(apiCallers[0]);
    const theirs = await addLink(apiCallers[1]);
    for (const foreign of [theirs, "missing"]) {
      await expect(
        apiCallers[0].bookmarkMetadata.update({
          bookmarkIds: [mine, foreign],
          status: "archived",
          subject: "x",
        }),
      ).rejects.toThrow(/not found/i);
    }
    expect(db.select().from(bookmarkMetadata).all()).toEqual([]);
    expect(await getMetadata(apiCallers[0], mine)).toEqual(DEFAULTS);
  });

  test<CustomTestContext>("handles the largest bulk and repeated ids", async ({
    apiCallers,
    db,
  }) => {
    const api = apiCallers[0];
    const { id: userId } = await api.users.whoami();
    const ids = Array.from({ length: 500 }, (_, i) => `b${i}`);
    await db
      .insert(bookmarks)
      .values(
        ids.map((id) => ({ id, userId, type: BookmarkTypes.TEXT as const })),
      );
    await api.bookmarkMetadata.update({
      bookmarkIds: [...ids.slice(0, 499), ids[0]],
      subject: "x",
    });
    await api.bookmarkMetadata.update({ bookmarkIds: ids, status: "try" });
    expect(db.select().from(bookmarkMetadata).all()).toHaveLength(500);
  });

  test<CustomTestContext>("first writes at the same time both land", async ({
    apiCallers,
    db,
  }) => {
    const api = apiCallers[0];
    const id = await addLink(api);
    await Promise.all([
      api.bookmarkMetadata.update({ bookmarkIds: [id], status: "try" }),
      api.bookmarkMetadata.update({ bookmarkIds: [id], subject: "AI" }),
      saveAiSuggestions(db, {
        bookmarkId: id,
        suggestions: { resourceType: "tool" },
        version: "1",
      }),
    ]);
    expect(await getMetadata(api, id)).toMatchObject({
      status: "try",
      subject: "AI",
      resourceType: null,
      suggestions: { resourceType: "tool" },
    });
  });

  test<CustomTestContext>("a read-only API key can't write", async ({
    apiCallers,
    db,
  }) => {
    const id = await addLink(apiCallers[0]);
    const { id: userId } = await apiCallers[0].users.whoami();
    const caller = getApiCaller(db, userId, undefined, "user", {
      type: "apiKey",
      keyId: "k",
      scopes: ["bookmarks:read"],
    });
    await expect(caller.bookmarkMetadata.subjects()).resolves.toEqual({
      subjects: [],
    });
    await expect(
      caller.bookmarkMetadata.update({ bookmarkIds: [id], status: "try" }),
    ).rejects.toThrow(/scope/);
  });
});

describe("archiving", () => {
  test<CustomTestContext>("has the effects of updateBookmark, once per change", async ({
    apiCallers,
    db,
  }) => {
    const api = apiCallers[0];
    const { id: userId } = await api.users.whoami();
    const viaUpdate = await addLink(api, "https://example.com/1");
    const viaMetadata = await addLink(api, "https://example.com/2");
    const reindex = getTestQueueMocks().triggerSearchReindex;
    const webhook = vi
      .spyOn(WebhooksService.prototype, "triggerWebhook")
      .mockResolvedValue();
    const rules = vi
      .spyOn(ruleEvents, "matchesAnyRule")
      .mockResolvedValue(true);
    const enqueueRule = getTestQueueMocks().ruleEngineEnqueue;
    const effects = async (id: string, act: () => Promise<unknown>) => {
      for (const mock of [reindex, webhook, enqueueRule]) {
        mock.mockClear();
      }
      db.update(bookmarks)
        .set({ modifiedAt: PAST })
        .where(eq(bookmarks.id, id))
        .run();
      await act();
      const bookmark = db
        .select()
        .from(bookmarks)
        .where(eq(bookmarks.id, id))
        .get()!;
      return JSON.parse(
        JSON.stringify({
          reindex: reindex.mock.calls,
          webhook: webhook.mock.calls,
          rule: enqueueRule.mock.calls,
          archived: bookmark.archived,
          touched: bookmark.modifiedAt!.getTime() !== PAST.getTime(),
        }).replaceAll(id, "ID"),
      );
    };

    try {
      for (const archived of [true, false]) {
        const expected = await effects(viaUpdate, () =>
          api.bookmarks.updateBookmark({ bookmarkId: viaUpdate, archived }),
        );
        expect(expected.archived).toBe(archived);
        expect(expected.reindex).toHaveLength(1);
        const status = archived ? "archived" : "try";
        const update = () =>
          api.bookmarkMetadata.update({ bookmarkIds: [viaMetadata], status });
        expect(await effects(viaMetadata, update)).toEqual(expected);
        // Nothing left to change
        expect(await effects(viaMetadata, update)).toEqual({
          reindex: [],
          webhook: [],
          rule: [],
          archived,
          touched: false,
        });
      }
      expect(webhook.mock.calls.every((c) => c[2] === userId)).toBe(true);
    } finally {
      webhook.mockRestore();
      rules.mockRestore();
    }
  });

  test<CustomTestContext>("keeps the status for later, whoever unarchives", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const url = "https://example.com/again";
    const id = await addLink(api, url);
    const status = async () => (await getMetadata(api, id))?.status;
    await api.bookmarkMetadata.update({ bookmarkIds: [id], status: "try" });

    await api.bookmarkMetadata.update({
      bookmarkIds: [id],
      status: "archived",
    });
    expect(await status()).toBe("archived");

    // An old client that only knows `archived`
    const updated = await api.bookmarks.updateBookmark({
      bookmarkId: id,
      archived: false,
    });
    expect(updated.metadata?.status).toBe("try");

    await api.bookmarks.updateBookmark({ bookmarkId: id, archived: true });
    expect(await status()).toBe("archived");

    const resaved = await api.bookmarks.createBookmark({
      type: BookmarkTypes.LINK,
      url,
    });
    expect(resaved).toMatchObject({
      id,
      alreadyExists: true,
      archived: false,
      metadata: { status: "try" },
    });
    expect(await status()).toBe("try");
  });
});

describe("AI suggestions", () => {
  test<CustomTestContext>("never change what the user chose", async ({
    apiCallers,
    db,
  }) => {
    const api = apiCallers[0];
    const id = await addLink(api);
    await api.bookmarkMetadata.update({
      bookmarkIds: [id],
      status: "active",
      resourceType: "article",
      subject: "Mine",
      application: "Mine",
      freshness: "outdated",
      verification: "failed",
      reviewDueAt: FUTURE,
      markReviewed: true,
    });
    const before = await getMetadata(api, id);
    const suggestions = {
      resourceType: "tool",
      subject: "AI",
      application: "AI",
    } as const;
    const extra = { verification: "verified", status: "try", userId: "x" };
    expect(
      await saveAiSuggestions(db, {
        bookmarkId: id,
        suggestions: { ...suggestions, ...extra },
        version: "1:test",
      }),
    ).toBe(true);
    expect(await getMetadata(api, id)).toEqual({ ...before, suggestions });
    expect(JSON.parse(rowOf(db, id)!.aiSuggestions!)).toEqual(suggestions);

    // A user edit keeps the suggestion, too.
    await api.bookmarkMetadata.update({ bookmarkIds: [id], subject: null });
    expect(await getMetadata(api, id)).toEqual({
      ...before,
      subject: null,
      suggestions,
    });

    await saveAiSuggestions(db, {
      bookmarkId: id,
      suggestions: null,
      version: "1:test",
    });
    expect(await getMetadata(api, id)).toEqual({ ...before, subject: null });
  });

  test<CustomTestContext>("are dropped for a deleted bookmark", async ({
    db,
  }) => {
    expect(
      await saveAiSuggestions(db, {
        bookmarkId: "gone",
        suggestions: { subject: "x" },
        version: "1",
      }),
    ).toBe(false);
    expect(db.select().from(bookmarkMetadata).all()).toEqual([]);
  });
});

test<CustomTestContext>("subjects are the caller's own, distinct and sorted", async ({
  apiCallers,
  db,
}) => {
  const [api, other] = apiCallers;
  const subjects = ["design", "AI", "design", ""];
  for (const [i, subject] of subjects.entries()) {
    const id = await addLink(api, `https://example.com/${i}`);
    await api.bookmarkMetadata.update({ bookmarkIds: [id], subject });
  }
  const theirs = await addLink(other);
  await other.bookmarkMetadata.update({
    bookmarkIds: [theirs],
    subject: "Theirs",
  });
  expect(await api.bookmarkMetadata.subjects()).toEqual({
    subjects: ["AI", "design"],
  });
  const plan = db.all<{ detail: string }>(
    sql`EXPLAIN QUERY PLAN SELECT DISTINCT subject FROM ${bookmarkMetadata} WHERE userId = 'x' AND subject IS NOT NULL`,
  );
  expect(plan[0].detail).toMatch(/^SEARCH .*userId=\?/);
});

test<CustomTestContext>("goes with its bookmark and its user", async ({
  apiCallers,
  db,
}) => {
  const api = apiCallers[0];
  const [one, two] = [
    await addLink(api, "https://example.com/1"),
    await addLink(api, "https://example.com/2"),
  ];
  await api.bookmarkMetadata.update({
    bookmarkIds: [one, two],
    status: "try",
  });
  await api.bookmarks.deleteBookmark({ bookmarkId: one });
  expect(rowOf(db, one)).toBeUndefined();
  expect(rowOf(db, two)).toBeDefined();
  const { id: userId } = await api.users.whoami();
  db.delete(users).where(eq(users.id, userId)).run();
  expect(db.select().from(bookmarkMetadata).all()).toEqual([]);
  expect(db.select().from(bookmarkLinks).all()).toEqual([]);
});
