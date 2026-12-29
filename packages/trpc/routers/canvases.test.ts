import { beforeEach, describe, expect, test } from "vitest";

import { visualCanvasItems } from "@karakeep/db/schema";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import type { ZApiKeyScope } from "@karakeep/shared/types/apiKeys";

import type { APICallerType, CustomTestContext } from "../testUtils";
import { defaultBeforeEach, getApiCaller } from "../testUtils";

async function createBookmark(api: APICallerType, text = "Canvas ref") {
  const b = await api.bookmarks.createBookmark({
    type: BookmarkTypes.TEXT,
    text,
  });
  return b.id;
}

const note = (content: string, x = 10, y = 20) => ({
  bookmarkId: null,
  kind: "note" as const,
  x,
  y,
  width: 240,
  height: 180,
  content,
});

const ref = (bookmarkId: string, x = 100, y = 120) => ({
  bookmarkId,
  kind: "bookmark" as const,
  x,
  y,
  width: 280,
  height: 240,
  content: "",
});

beforeEach<CustomTestContext>(defaultBeforeEach(true));

describe("Canvases Routes", () => {
  test<CustomTestContext>("create, list, rename and delete", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const a = await api.canvases.create({ name: "  Moodboard  " });
    const b = await api.canvases.create({ name: "Research" });
    expect(a!.name).toBe("Moodboard");

    const list = await api.canvases.list();
    expect(list.map((c) => c.id).sort()).toEqual([a!.id, b!.id].sort());

    await api.canvases.rename({ canvasId: a!.id, name: "Renamed" });
    const got = await api.canvases.get({ canvasId: a!.id });
    expect(got.canvas.name).toBe("Renamed");

    await api.canvases.delete({ canvasId: b!.id });
    expect((await api.canvases.list()).map((c) => c.id)).toEqual([a!.id]);
  });

  test<CustomTestContext>("rejects blank names", async ({ apiCallers }) => {
    const api = apiCallers[0];
    await expect(api.canvases.create({ name: "   " })).rejects.toThrow();
    const c = await api.canvases.create({ name: "Ok" });
    await expect(
      api.canvases.rename({ canvasId: c!.id, name: "" }),
    ).rejects.toThrow();
  });

  test<CustomTestContext>("save persists items and replaces them on re-save", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const bookmarkId = await createBookmark(api);
    const c = await api.canvases.create({ name: "Board" });

    await api.canvases.save({
      canvasId: c!.id,
      items: [note("first"), ref(bookmarkId)],
    });
    let got = await api.canvases.get({ canvasId: c!.id });
    expect(got.items).toHaveLength(2);
    expect(got.items.find((i) => i.kind === "note")!.content).toBe("first");
    expect(got.items.find((i) => i.kind === "bookmark")).toMatchObject({
      bookmarkId,
      x: 100,
      y: 120,
      width: 280,
      height: 240,
    });

    // Move, resize and edit, then remove the reference.
    await api.canvases.save({
      canvasId: c!.id,
      items: [{ ...note("edited", 300, 400), width: 500, height: 320 }],
    });
    got = await api.canvases.get({ canvasId: c!.id });
    expect(got.items).toHaveLength(1);
    expect(got.items[0]).toMatchObject({
      kind: "note",
      content: "edited",
      x: 300,
      y: 400,
      width: 500,
      height: 320,
    });

    // Removing the item from the canvas keeps the bookmark.
    const bookmark = await api.bookmarks.getBookmark({ bookmarkId });
    expect(bookmark.id).toBe(bookmarkId);
  });

  test<CustomTestContext>("save keeps item order (stacking)", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const c = await api.canvases.create({ name: "Board" });
    const items = ["a", "b", "c", "d"].map((s) => note(s));
    await api.canvases.save({ canvasId: c!.id, items });
    const got = await api.canvases.get({ canvasId: c!.id });
    expect(got.items.map((i) => i.content)).toEqual(["a", "b", "c", "d"]);
    expect(got.items.map((i) => i.sortOrder)).toEqual([0, 1, 2, 3]);

    // Bringing "a" to the front reorders the persisted stack.
    await api.canvases.save({
      canvasId: c!.id,
      items: ["b", "c", "d", "a"].map((s) => note(s)),
    });
    const reordered = await api.canvases.get({ canvasId: c!.id });
    expect(reordered.items.map((i) => i.content)).toEqual(["b", "c", "d", "a"]);
  });

  test<CustomTestContext>("get orders items by sortOrder, not insertion order", async ({
    apiCallers,
    db,
  }) => {
    const api = apiCallers[0];
    const c = await api.canvases.create({ name: "Board" });
    // Insert rows so that physical (rowid) order is the reverse of the
    // stacking order; get must still return them bottom-to-top.
    await db.insert(visualCanvasItems).values(
      [
        { content: "top", sortOrder: 2 },
        { content: "middle", sortOrder: 1 },
        { content: "bottom", sortOrder: 0 },
      ].map((row) => ({
        ...note(row.content),
        ...row,
        canvasId: c!.id,
      })),
    );
    const got = await api.canvases.get({ canvasId: c!.id });
    expect(got.items.map((i) => i.content)).toEqual([
      "bottom",
      "middle",
      "top",
    ]);
  });

  test<CustomTestContext>("save ignores client-sent sortOrder and uses array order", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const c = await api.canvases.create({ name: "Board" });
    // An older or misbehaving client may send extra fields; they're stripped.
    const items = [
      { ...note("first"), sortOrder: 99 },
      { ...note("second"), sortOrder: -5 },
    ];
    await api.canvases.save({ canvasId: c!.id, items });
    const got = await api.canvases.get({ canvasId: c!.id });
    expect(got.items.map((i) => [i.content, i.sortOrder] as const)).toEqual([
      ["first", 0],
      ["second", 1],
    ]);
  });

  test<CustomTestContext>("viewport persists", async ({ apiCallers }) => {
    const api = apiCallers[0];
    const c = await api.canvases.create({ name: "Board" });
    await api.canvases.saveViewport({
      canvasId: c!.id,
      viewportX: -120.5,
      viewportY: 64,
      zoom: 0.5,
    });
    const got = await api.canvases.get({ canvasId: c!.id });
    expect(got.canvas).toMatchObject({
      viewportX: -120.5,
      viewportY: 64,
      zoom: 0.5,
    });
    await expect(
      api.canvases.saveViewport({
        canvasId: c!.id,
        viewportX: 0,
        viewportY: 0,
        zoom: 100,
      }),
    ).rejects.toThrow();
  });

  test<CustomTestContext>("validates item kind and bookmark reference", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const bookmarkId = await createBookmark(api);
    const c = await api.canvases.create({ name: "Board" });
    await expect(
      api.canvases.save({
        canvasId: c!.id,
        items: [{ ...note("x"), bookmarkId }],
      }),
    ).rejects.toThrow();
    await expect(
      api.canvases.save({
        canvasId: c!.id,
        items: [{ ...ref(bookmarkId), bookmarkId: null }],
      }),
    ).rejects.toThrow();
    await expect(
      api.canvases.save({
        canvasId: c!.id,
        items: [ref("does-not-exist")],
      }),
    ).rejects.toThrow(/Bookmark not found/);
  });

  test<CustomTestContext>("deleting a bookmark removes it from canvases", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const bookmarkId = await createBookmark(api);
    const c = await api.canvases.create({ name: "Board" });
    await api.canvases.save({
      canvasId: c!.id,
      items: [ref(bookmarkId), note("stays")],
    });
    await api.bookmarks.deleteBookmark({ bookmarkId });
    const got = await api.canvases.get({ canvasId: c!.id });
    expect(got.items.map((i) => i.kind)).toEqual(["note"]);
  });

  test<CustomTestContext>("deleting a canvas keeps its bookmarks", async ({
    apiCallers,
  }) => {
    const api = apiCallers[0];
    const bookmarkId = await createBookmark(api);
    const c = await api.canvases.create({ name: "Board" });
    await api.canvases.save({ canvasId: c!.id, items: [ref(bookmarkId)] });
    await api.canvases.delete({ canvasId: c!.id });
    await expect(api.canvases.get({ canvasId: c!.id })).rejects.toThrow(
      /Canvas not found/,
    );
    expect((await api.bookmarks.getBookmark({ bookmarkId })).id).toBe(
      bookmarkId,
    );
  });

  test<CustomTestContext>("ownership isolation", async ({ apiCallers }) => {
    const owner = apiCallers[0];
    const other = apiCallers[1];
    const ownerBookmark = await createBookmark(owner);
    const c = await owner.canvases.create({ name: "Private" });
    await owner.canvases.save({
      canvasId: c!.id,
      items: [note("secret"), ref(ownerBookmark)],
    });

    expect(await other.canvases.list()).toEqual([]);
    await expect(other.canvases.get({ canvasId: c!.id })).rejects.toThrow(
      /Canvas not found/,
    );
    await expect(
      other.canvases.save({ canvasId: c!.id, items: [] }),
    ).rejects.toThrow(/Canvas not found/);
    await expect(
      other.canvases.saveViewport({
        canvasId: c!.id,
        viewportX: 1,
        viewportY: 1,
        zoom: 1,
      }),
    ).rejects.toThrow(/Canvas not found/);
    await expect(
      other.canvases.rename({ canvasId: c!.id, name: "Mine now" }),
    ).rejects.toThrow(/Canvas not found/);
    await expect(other.canvases.delete({ canvasId: c!.id })).rejects.toThrow(
      /Canvas not found/,
    );

    // Can't place someone else's bookmark on your own canvas.
    const otherCanvas = await other.canvases.create({ name: "Mine" });
    await expect(
      other.canvases.save({
        canvasId: otherCanvas!.id,
        items: [ref(ownerBookmark)],
      }),
    ).rejects.toThrow(/Bookmark not found/);

    // Owner's canvas is untouched.
    const got = await owner.canvases.get({ canvasId: c!.id });
    expect(got.canvas.name).toBe("Private");
    expect(got.items).toHaveLength(2);
  });

  describe("versions and stable item ids", () => {
    test<CustomTestContext>("items keep their ids across saves", async ({
      apiCallers,
    }) => {
      const api = apiCallers[0];
      const c = await api.canvases.create({ name: "Ids" });
      const first = await api.canvases.save({
        canvasId: c!.id,
        items: [note("a"), note("b")],
      });
      expect(first.itemIds).toHaveLength(2);
      const [idA, idB] = first.itemIds;

      // Edit a, drop b, add c, and put a on top.
      const second = await api.canvases.save({
        canvasId: c!.id,
        items: [{ ...note("c") }, { ...note("a, edited", 50, 60), id: idA }],
      });
      expect(second.itemIds[1]).toBe(idA);
      expect(second.itemIds[0]).not.toBe(idB);

      const got = await api.canvases.get({ canvasId: c!.id });
      expect(got.items.map((i) => [i.id, i.content, i.x])).toEqual([
        [second.itemIds[0], "c", 10],
        [idA, "a, edited", 50],
      ]);
    });

    test<CustomTestContext>("ids from elsewhere aren't reused", async ({
      apiCallers,
    }) => {
      const [owner, other] = apiCallers;
      const mine = await owner.canvases.create({ name: "Mine" });
      const { itemIds } = await owner.canvases.save({
        canvasId: mine!.id,
        items: [note("private")],
      });

      // Another user (or another canvas) names that id: it becomes a new item.
      const theirs = await other!.canvases.create({ name: "Theirs" });
      const res = await other!.canvases.save({
        canvasId: theirs!.id,
        items: [{ ...note("hijack"), id: itemIds[0] }],
      });
      expect(res.itemIds[0]).not.toBe(itemIds[0]);
      const ownerItems = (await owner.canvases.get({ canvasId: mine!.id }))
        .items;
      expect(ownerItems.map((i) => [i.id, i.content])).toEqual([
        [itemIds[0], "private"],
      ]);

      // A duplicated id only keeps the first occurrence.
      const dup = await owner.canvases.save({
        canvasId: mine!.id,
        items: [
          { ...note("one"), id: itemIds[0] },
          { ...note("two"), id: itemIds[0] },
        ],
      });
      expect(dup.itemIds[0]).toBe(itemIds[0]);
      expect(dup.itemIds[1]).not.toBe(itemIds[0]);
    });

    test<CustomTestContext>("baseVersion rejects stale saves", async ({
      apiCallers,
    }) => {
      const api = apiCallers[0];
      const c = await api.canvases.create({ name: "Versions" });
      expect((await api.canvases.get({ canvasId: c!.id })).canvas.version).toBe(
        0,
      );

      const tabA = await api.canvases.save({
        canvasId: c!.id,
        items: [note("from A")],
        baseVersion: 0,
      });
      expect(tabA.version).toBe(1);

      // Another tab still based on version 0 is rejected and changes nothing.
      await expect(
        api.canvases.save({
          canvasId: c!.id,
          items: [note("from B")],
          baseVersion: 0,
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      const got = await api.canvases.get({ canvasId: c!.id });
      expect(got.canvas.version).toBe(1);
      expect(got.items.map((i) => i.content)).toEqual(["from A"]);

      // Clients that don't send a version keep last-write-wins.
      const legacy = await api.canvases.save({
        canvasId: c!.id,
        items: [note("legacy")],
      });
      expect(legacy.version).toBe(2);

      // Viewport changes don't bump the version.
      await api.canvases.saveViewport({
        canvasId: c!.id,
        viewportX: 5,
        viewportY: 5,
        zoom: 1,
      });
      expect((await api.canvases.get({ canvasId: c!.id })).canvas.version).toBe(
        2,
      );
    });
  });

  describe("API key scopes", () => {
    // An API-key caller acting as the first seeded user.
    async function keyCaller(
      { db, apiCallers }: CustomTestContext,
      scopes: ZApiKeyScope[],
    ) {
      const { id } = await apiCallers[0].users.whoami();
      return getApiCaller(db, id, undefined, "user", {
        type: "apiKey",
        keyId: "key",
        scopes,
      });
    }

    test<CustomTestContext>("bookmark-only keys can't use canvases", async (ctx) => {
      const canvas = await ctx.apiCallers[0].canvases.create({ name: "Mine" });
      const api = await keyCaller(ctx, ["bookmarks:readwrite"]);

      // Bookmark access is unchanged.
      await expect(api.bookmarks.getBookmarks({})).resolves.toBeDefined();
      await expect(api.canvases.list()).rejects.toThrow(/canvases:read/);
      await expect(api.canvases.get({ canvasId: canvas!.id })).rejects.toThrow(
        /canvases:read/,
      );
      await expect(
        api.canvases.save({ canvasId: canvas!.id, items: [note("x")] }),
      ).rejects.toThrow(/canvases:readwrite/);
    });

    test<CustomTestContext>("canvas-scoped keys", async (ctx) => {
      const canvas = await ctx.apiCallers[0].canvases.create({ name: "Mine" });

      const reader = await keyCaller(ctx, ["canvases:read"]);
      expect((await reader.canvases.list()).map((c) => c.id)).toEqual([
        canvas!.id,
      ]);
      await expect(
        reader.canvases.save({ canvasId: canvas!.id, items: [note("x")] }),
      ).rejects.toThrow(/canvases:readwrite/);
      // A canvas scope doesn't open up bookmarks.
      await expect(reader.bookmarks.getBookmarks({})).rejects.toThrow(
        /bookmarks:read/,
      );

      const writer = await keyCaller(ctx, ["canvases:readwrite"]);
      await writer.canvases.save({ canvasId: canvas!.id, items: [note("x")] });
      expect(
        (await writer.canvases.get({ canvasId: canvas!.id })).items,
      ).toHaveLength(1);
    });

    test<CustomTestContext>("full-access keys can use canvases", async (ctx) => {
      const api = await keyCaller(ctx, ["fullaccess"]);
      const canvas = await api.canvases.create({ name: "Full" });
      await api.canvases.save({ canvasId: canvas!.id, items: [note("x")] });
      expect((await api.canvases.list()).map((c) => c.id)).toEqual([
        canvas!.id,
      ]);
    });
  });

  describe("workspace items", () => {
    const column = (title: string, extra = {}) => ({
      bookmarkId: null,
      kind: "column" as const,
      x: 0,
      y: 0,
      width: 300,
      height: 400,
      content: title,
      ...extra,
    });

    test<CustomTestContext>("style, data and column membership round-trip, with client ids", async ({
      apiCallers,
    }) => {
      const api = apiCallers[0];
      const c = await api.canvases.create({ name: "Rich" });
      const res = await api.canvases.save({
        canvasId: c!.id,
        items: [
          column("Ideas", { id: "client-col" }),
          {
            ...note("in column"),
            id: "client-note",
            parentItemId: "client-col",
            style: { color: "blue", locked: true },
            data: { doc: { root: {} }, longForm: false },
          },
          {
            ...note("todo"),
            kind: "todo" as const,
            id: "client-todo",
            data: { items: [{ id: "t1", text: "Buy", done: false }] },
          },
          {
            ...note(""),
            kind: "connector" as const,
            width: 0,
            height: 10,
            data: {
              from: { itemId: "client-note" },
              to: { itemId: "client-todo", anchor: { x: 1, y: 0.5 } },
              label: "next",
            },
          },
        ],
      });
      const [colId, noteId, todoId, lineId] = res.itemIds;
      expect(colId).not.toBe("client-col");
      const got = await api.canvases.get({ canvasId: c!.id });
      const byId = new Map(got.items.map((i) => [i.id, i]));
      expect(byId.get(noteId!)).toMatchObject({
        parentItemId: colId,
        style: { color: "blue", locked: true },
        data: { longForm: false },
      });
      expect(byId.get(todoId!)!.data).toEqual({
        items: [{ id: "t1", text: "Buy", done: false }],
      });
      expect(byId.get(lineId!)!.data).toMatchObject({
        from: { itemId: noteId },
        to: { itemId: todoId, anchor: { x: 1, y: 0.5 } },
        label: "next",
      });
    });

    test<CustomTestContext>("older clients keep style, data and column membership", async ({
      apiCallers,
    }) => {
      const api = apiCallers[0];
      const c = await api.canvases.create({ name: "Compat" });
      const { itemIds } = await api.canvases.save({
        canvasId: c!.id,
        items: [
          column("Col", { id: "col" }),
          {
            ...note("styled"),
            id: "n",
            parentItemId: "col",
            style: { color: "pink" },
            data: { doc: { root: { children: [] } } },
          },
        ],
      });
      // An old client only knows id/bookmarkId/kind/geometry/content; it moves
      // the note and adds one of its own.
      const old = await api.canvases.save({
        canvasId: c!.id,
        items: [
          { ...column("Col"), id: itemIds[0] },
          { ...note("styled, moved", 500, 500), id: itemIds[1] },
          note("from old client"),
        ],
        baseVersion: 1,
      });
      expect(old.itemIds.slice(0, 2)).toEqual(itemIds);
      const got = await api.canvases.get({ canvasId: c!.id });
      expect(got.items[1]).toMatchObject({
        id: itemIds[1],
        x: 500,
        content: "styled, moved",
        parentItemId: itemIds[0],
        style: { color: "pink" },
        data: { doc: { root: { children: [] } } },
      });
      expect(got.items[2]).toMatchObject({
        style: {},
        data: {},
        parentItemId: null,
      });

      // Deleting the column (old client) drops the membership; deleting a
      // line's card detaches the line where the card was.
      const withLine = await api.canvases.save({
        canvasId: c!.id,
        items: [
          { ...note("a", 100, 100), id: itemIds[1] },
          {
            ...note(""),
            kind: "connector" as const,
            data: {
              from: { itemId: itemIds[1] },
              to: { point: { x: 0, y: 0 } },
            },
          },
        ],
      });
      expect(
        (await api.canvases.get({ canvasId: c!.id })).items[0]!.parentItemId,
      ).toBeNull();
      await api.canvases.save({
        canvasId: c!.id,
        items: [
          { ...note(""), kind: "connector" as const, id: withLine.itemIds[1] },
        ],
      });
      const line = (await api.canvases.get({ canvasId: c!.id })).items[0]!;
      expect(line.data).toEqual({
        from: { point: { x: 220, y: 190 } },
        to: { point: { x: 0, y: 0 } },
      });
    });

    test<CustomTestContext>("rejects invalid payloads", async ({
      apiCallers,
    }) => {
      const api = apiCallers[0];
      const c = await api.canvases.create({ name: "Invalid" });
      const bad = [
        { ...note(""), kind: "todo" as const, data: { items: "nope" } },
        { ...note(""), kind: "connector" as const, data: { from: {}, to: {} } },
        { ...note(""), kind: "board" as const, data: {} },
        { ...note(""), kind: "nope" },
        { ...note(""), data: { blob: "x".repeat(768_001) } },
        { ...note(""), style: { caption: "x".repeat(2001) } },
        { ...note(""), width: 5 },
      ];
      for (const item of bad) {
        await expect(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          api.canvases.save({ canvasId: c!.id, items: [item as any] }),
        ).rejects.toThrow();
      }
      expect((await api.canvases.get({ canvasId: c!.id })).canvas.version).toBe(
        0,
      );
      // Rich text and sketches can be large.
      await api.canvases.save({
        canvasId: c!.id,
        items: [{ ...note(""), data: { blob: "x".repeat(600_000) } }],
      });
    });

    test<CustomTestContext>("other users' items and canvases are out of reach", async ({
      apiCallers,
    }) => {
      const [owner, other] = apiCallers;
      const mine = await owner.canvases.create({ name: "Mine" });
      const { itemIds } = await owner.canvases.save({
        canvasId: mine!.id,
        items: [note("private")],
      });
      const theirs = await other!.canvases.create({ name: "Theirs" });
      // A line or column membership naming someone else's item is dropped.
      const res = await other!.canvases.save({
        canvasId: theirs!.id,
        items: [
          { ...note("x"), parentItemId: itemIds[0] },
          {
            ...note(""),
            kind: "connector" as const,
            data: {
              from: { itemId: itemIds[0] },
              to: { point: { x: 1, y: 1 } },
            },
          },
        ],
      });
      const got = await other!.canvases.get({ canvasId: theirs!.id });
      expect(got.items[0]!.parentItemId).toBeNull();
      expect((got.items[1]!.data as { from: unknown }).from).toEqual({
        point: { x: 10, y: 20 },
      });
      expect(res.itemIds).toHaveLength(2);
      // Board cards can't show someone else's canvas.
      await expect(
        other!.canvases.save({
          canvasId: theirs!.id,
          items: [
            {
              ...note(""),
              kind: "board" as const,
              data: { canvasId: mine!.id },
            },
          ],
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        other!.canvases.create({ name: "Sneaky", parentCanvasId: mine!.id }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        other!.canvases.breadcrumbs({ canvasId: mine!.id }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        other!.canvases.duplicate({ canvasId: mine!.id }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        other!.canvases.moveItemsToBoard({
          canvasId: theirs!.id,
          itemIds: res.itemIds,
          targetCanvasId: mine!.id,
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        other!.canvases.moveItemsToBoard({
          canvasId: mine!.id,
          itemIds,
          targetCanvasId: theirs!.id,
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(
        (await owner.canvases.get({ canvasId: mine!.id })).items,
      ).toHaveLength(1);
    });
  });

  describe("nested boards", () => {
    const boardCard = (canvasId: string, extra = {}) => ({
      bookmarkId: null,
      kind: "board" as const,
      x: 0,
      y: 0,
      width: 200,
      height: 160,
      content: "",
      data: { canvasId },
      ...extra,
    });

    test<CustomTestContext>("board cards nest boards; breadcrumbs; removing the card keeps the board", async ({
      apiCallers,
    }) => {
      const api = apiCallers[0];
      const root = await api.canvases.create({ name: "Root" });
      const child = await api.canvases.create({
        name: "Child",
        parentCanvasId: root!.id,
      });
      const grandchild = await api.canvases.create({ name: "Grandchild" });
      await api.canvases.save({
        canvasId: root!.id,
        items: [boardCard(child!.id)],
      });
      await api.canvases.save({
        canvasId: child!.id,
        items: [boardCard(grandchild!.id), note("x")],
      });
      expect(
        (await api.canvases.breadcrumbs({ canvasId: grandchild!.id })).map(
          (c) => c.name,
        ),
      ).toEqual(["Root", "Child", "Grandchild"]);
      const list = await api.canvases.list();
      expect(list.find((c) => c.id === child!.id)).toMatchObject({
        parentCanvasId: root!.id,
        itemCount: 2,
      });
      expect(list.filter((c) => !c.parentCanvasId).map((c) => c.name)).toEqual([
        "Root",
      ]);

      // No cycles.
      await expect(
        api.canvases.save({
          canvasId: grandchild!.id,
          items: [boardCard(root!.id)],
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        api.canvases.save({ canvasId: root!.id, items: [boardCard(root!.id)] }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      // Removing the card makes the board top-level, not gone.
      await api.canvases.save({ canvasId: child!.id, items: [note("x")] });
      const after = await api.canvases.get({ canvasId: grandchild!.id });
      expect(after.canvas.parentCanvasId).toBeNull();
    });

    test<CustomTestContext>("deleting a board keeps its boards and removes its cards", async ({
      apiCallers,
    }) => {
      const api = apiCallers[0];
      const root = await api.canvases.create({ name: "Root" });
      const child = await api.canvases.create({ name: "Child" });
      const inner = await api.canvases.create({ name: "Inner" });
      await api.canvases.save({
        canvasId: root!.id,
        items: [note("stay"), boardCard(child!.id)],
      });
      await api.canvases.save({
        canvasId: child!.id,
        items: [boardCard(inner!.id)],
      });
      const before = (await api.canvases.get({ canvasId: root!.id })).canvas
        .version;
      await api.canvases.delete({ canvasId: child!.id });
      const rootNow = await api.canvases.get({ canvasId: root!.id });
      expect(rootNow.items.map((i) => i.content)).toEqual(["stay"]);
      expect(rootNow.canvas.version).toBe(before + 1);
      const innerNow = await api.canvases.get({ canvasId: inner!.id });
      expect(innerNow.canvas.parentCanvasId).toBeNull();
    });

    test<CustomTestContext>("moveItemsToBoard keeps ids, takes columns' cards and lines along", async ({
      apiCallers,
    }) => {
      const api = apiCallers[0];
      const src = await api.canvases.create({ name: "Src" });
      const dst = await api.canvases.create({ name: "Dst" });
      const inner = await api.canvases.create({ name: "Inner" });
      await api.canvases.saveViewport({
        canvasId: dst!.id,
        viewportX: -200,
        viewportY: -100,
        zoom: 2,
      });
      await api.canvases.save({ canvasId: dst!.id, items: [note("already")] });
      const saved = await api.canvases.save({
        canvasId: src!.id,
        items: [
          { ...note("col", 100, 100), kind: "column" as const, id: "col" },
          { ...note("in col", 110, 150), id: "a", parentItemId: "col" },
          { ...note("stays", 600, 600), id: "b" },
          {
            ...note(""),
            kind: "connector" as const,
            id: "l1",
            data: { from: { itemId: "a" }, to: { itemId: "col" } },
          },
          {
            ...note(""),
            kind: "connector" as const,
            id: "l2",
            data: { from: { itemId: "a" }, to: { itemId: "b" } },
          },
          boardCard(inner!.id, { id: "board", x: 1000, y: 100 }),
        ],
      });
      const [colId, aId, bId, l1Id, l2Id, boardId] = saved.itemIds;

      // Stale versions are rejected.
      await expect(
        api.canvases.moveItemsToBoard({
          canvasId: src!.id,
          itemIds: [colId!],
          targetCanvasId: dst!.id,
          baseVersion: 0,
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });

      const res = await api.canvases.moveItemsToBoard({
        canvasId: src!.id,
        itemIds: [colId!, boardId!],
        targetCanvasId: dst!.id,
        baseVersion: saved.version,
      });
      expect(res.movedIds.sort()).toEqual([colId, aId, l1Id, boardId].sort());
      const srcNow = await api.canvases.get({ canvasId: src!.id });
      expect(srcNow.canvas.version).toBe(saved.version + 1);
      expect(srcNow.items.map((i) => i.id)).toEqual([bId, l2Id]);
      expect(srcNow.items[1]!.data).toEqual({
        from: { point: { x: 230, y: 240 } },
        to: { itemId: bId },
      });
      const dstNow = await api.canvases.get({ canvasId: dst!.id });
      expect(dstNow.items.map((i) => i.content)[0]).toBe("already");
      const col = dstNow.items.find((i) => i.id === colId)!;
      // Top left of the target's viewport (100,50) plus a margin.
      expect([col.x, col.y]).toEqual([140, 90]);
      expect(dstNow.items.find((i) => i.id === aId)).toMatchObject({
        parentItemId: colId,
        x: 150,
        y: 140,
      });
      expect(
        (await api.canvases.get({ canvasId: inner!.id })).canvas.parentCanvasId,
      ).toBe(dst!.id);
    });

    test<CustomTestContext>("duplicate deep-copies boards", async ({
      apiCallers,
    }) => {
      const api = apiCallers[0];
      const bookmarkId = await createBookmark(api);
      const root = await api.canvases.create({ name: "Root" });
      const child = await api.canvases.create({ name: "Child" });
      await api.canvases.save({
        canvasId: child!.id,
        items: [ref(bookmarkId)],
      });
      await api.canvases.save({
        canvasId: root!.id,
        items: [
          { ...note("n"), id: "n" },
          boardCard(child!.id, { id: "b" }),
          {
            ...note(""),
            kind: "connector" as const,
            data: { from: { itemId: "n" }, to: { itemId: "b" } },
          },
        ],
      });
      const copy = await api.canvases.duplicate({
        canvasId: root!.id,
        name: "Root copy",
      });
      expect(copy).toMatchObject({ name: "Root copy", parentCanvasId: null });
      const got = await api.canvases.get({ canvasId: copy.id });
      const [n, b, line] = got.items;
      const childCopyId = (b!.data as { canvasId: string }).canvasId;
      expect(childCopyId).not.toBe(child!.id);
      expect(line!.data).toEqual({
        from: { itemId: n!.id },
        to: { itemId: b!.id },
      });
      const childCopy = await api.canvases.get({ canvasId: childCopyId });
      expect(childCopy.canvas.parentCanvasId).toBe(copy.id);
      expect(childCopy.items[0]!.bookmarkId).toBe(bookmarkId);
      // The original is untouched.
      expect(
        (await api.canvases.get({ canvasId: child!.id })).canvas.parentCanvasId,
      ).toBe(root!.id);
      expect((await api.canvases.list()).length).toBe(4);
    });
  });
});
