import { describe, expect, it, vi } from "vitest";

import type { CanvasItem } from "./CanvasItemView";
import type { CanvasSaveHandlers, CanvasSnapshot } from "./canvasSaveQueue";
import { createCanvasSaveQueue, sameItems } from "./canvasSaveQueue";

const note = (key: string, content: string): CanvasItem => ({
  key,
  bookmarkId: null,
  kind: "note",
  x: 0,
  y: 0,
  width: 200,
  height: 120,
  content,
});

function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const snapshot: CanvasSnapshot = {
    canvasId: "canvas-a",
    items: [note("k1", "first")],
    view: { x: 0, y: 0, zoom: 1 },
  };
  const handlers: CanvasSaveHandlers = {
    saveItems: vi.fn().mockResolvedValue({ ok: true }),
    saveViewport: vi.fn().mockResolvedValue({ ok: true }),
    fetchLatest: vi.fn(),
    onAdopt: vi.fn(),
    onConflict: vi.fn(),
    saveDraft: vi.fn(),
    onSaving: vi.fn(),
    onSaved: vi.fn(),
    onError: vi.fn(),
  };
  const queue = createCanvasSaveQueue(
    () => snapshot,
    () => handlers,
  );
  return { snapshot, handlers, queue };
}

describe("createCanvasSaveQueue", () => {
  it("sends items by id, without client keys", async () => {
    const { handlers, queue } = setup();
    queue.markItemsDirty();
    expect(await queue.flush()).toBe(true);
    expect(handlers.saveItems).toHaveBeenCalledWith(
      {
        canvasId: "canvas-a",
        items: [expect.not.objectContaining({ key: expect.anything() })],
      },
      { keepalive: false },
    );
    // A loaded item's key is its server id.
    expect(vi.mocked(handlers.saveItems).mock.calls[0]![0].items[0]!.id).toBe(
      "k1",
    );
    expect(queue.isDirty()).toBe(false);
  });

  it("uses the server's ids for new items in later saves", async () => {
    const { snapshot, handlers, queue } = setup();
    const slow = deferred();
    vi.mocked(handlers.saveItems)
      .mockImplementationOnce(async () => {
        await slow.promise;
        return { ok: true, version: 1, itemIds: ["k1", "srv-2"] };
      })
      .mockResolvedValue({ ok: true });
    snapshot.items = [note("k1", "loaded"), note("local-2", "new")];
    queue.markItemsDirty();
    void queue.flush();
    // Edited again while the first save is in flight.
    snapshot.items = [note("k1", "loaded"), note("local-2", "new, edited")];
    queue.markItemsDirty();
    const second = queue.flush();
    slow.resolve();
    await second;
    const ids = (call: number) =>
      vi.mocked(handlers.saveItems).mock.calls[call]![0].items.map((i) => i.id);
    expect(ids(0)).toEqual(["k1", "local-2"]);
    expect(ids(1)).toEqual(["k1", "srv-2"]);

    // A server without ids (older version) just gets the keys.
    queue.reset();
    snapshot.items = [note("local-3", "x")];
    queue.markItemsDirty();
    await queue.flush();
    snapshot.items = [note("local-3", "y")];
    queue.markItemsDirty();
    await queue.flush();
    expect(ids(3)).toEqual(["local-3"]);
  });

  it("on unload, sends right away instead of after an in-flight save", async () => {
    const { snapshot, handlers, queue } = setup();
    const slow = deferred();
    vi.mocked(handlers.saveItems).mockReturnValueOnce(slow.promise);

    queue.markItemsDirty();
    void queue.flush(); // autosave in flight
    await Promise.resolve();
    expect(handlers.saveItems).toHaveBeenCalledTimes(1);
    snapshot.items = [note("k1", "last words")];
    queue.markItemsDirty();
    const leaving = queue.flush("unload");
    // Sent now, without waiting for the first save to finish.
    expect(handlers.saveItems).toHaveBeenCalledTimes(2);
    expect(handlers.saveItems).toHaveBeenLastCalledWith(
      {
        canvasId: "canvas-a",
        items: [expect.objectContaining({ content: "last words" })],
      },
      { keepalive: true },
    );
    slow.resolve();
    expect(await leaving).toBe(true);
    expect(queue.hasUnsavedItems()).toBe(false);
  });

  it("when hidden, a keepalive save still waits for the one in flight", async () => {
    const { snapshot, handlers, queue } = setup();
    const slow = deferred();
    vi.mocked(handlers.saveItems).mockReturnValueOnce(slow.promise);

    queue.markItemsDirty();
    void queue.flush();
    snapshot.items = [note("k1", "newer")];
    queue.markItemsDirty();
    const hidden = queue.flush("hidden");
    await Promise.resolve();
    // The page is still alive, so order is kept.
    expect(handlers.saveItems).toHaveBeenCalledTimes(1);
    slow.resolve();
    expect(await hidden).toBe(true);
    expect(handlers.saveItems).toHaveBeenLastCalledWith(expect.anything(), {
      keepalive: true,
    });
  });

  it("settle waits for a save that is already in flight", async () => {
    const { handlers, queue } = setup();
    const slow = deferred();
    vi.mocked(handlers.saveItems).mockReturnValueOnce(slow.promise);

    queue.markItemsDirty();
    void queue.flush(); // the debounced autosave starts a save
    let settled: boolean | undefined;
    const switching = queue.settle().then((ok) => (settled = ok));

    await Promise.resolve();
    expect(settled).toBeUndefined(); // still waiting on the in-flight save
    slow.resolve();
    await switching;
    expect(settled).toBe(true);
  });

  it("settle reports failure and keeps the edits pending (regression)", async () => {
    const { snapshot, handlers, queue } = setup();
    const slow = deferred();
    vi.mocked(handlers.saveItems).mockReturnValueOnce(slow.promise);

    queue.markItemsDirty();
    void queue.flush();
    const switching = queue.settle();
    slow.reject(new Error("network down"));

    // The switch must not go ahead...
    expect(await switching).toBe(false);
    expect(handlers.onError).toHaveBeenCalledWith(
      "canvas-a",
      expect.any(Error),
    );
    // ...and the edits for this canvas are still pending.
    expect(queue.isDirty()).toBe(true);

    // Retry sends the same canvas's latest items again.
    snapshot.items = [note("k1", "first, edited")];
    expect(await queue.flush()).toBe(true);
    expect(handlers.saveItems).toHaveBeenLastCalledWith(
      {
        canvasId: "canvas-a",
        items: [expect.objectContaining({ content: "first, edited" })],
      },
      { keepalive: false },
    );
    expect(queue.isDirty()).toBe(false);
    expect(await queue.settle()).toBe(true);
  });

  it("settle also saves edits made while a save was in flight", async () => {
    const { snapshot, handlers, queue } = setup();
    const slow = deferred();
    vi.mocked(handlers.saveItems).mockReturnValueOnce(slow.promise);

    queue.markItemsDirty();
    const switching = queue.settle();
    // The user keeps typing while the first save is in flight.
    snapshot.items = [note("k1", "typed during save")];
    queue.markItemsDirty();
    slow.resolve();

    expect(await switching).toBe(true);
    expect(handlers.saveItems).toHaveBeenCalledTimes(2);
    expect(handlers.saveItems).toHaveBeenLastCalledWith(
      {
        canvasId: "canvas-a",
        items: [expect.objectContaining({ content: "typed during save" })],
      },
      { keepalive: false },
    );
  });

  it("runs saves in order so an older payload never lands last", async () => {
    const { snapshot, handlers, queue } = setup();
    const order: string[] = [];
    const slow = deferred();
    vi.mocked(handlers.saveItems)
      .mockImplementationOnce(async (input) => {
        await slow.promise;
        order.push(input.items[0]!.content);
      })
      .mockImplementationOnce(async (input) => {
        order.push(input.items[0]!.content);
      });

    queue.markItemsDirty();
    void queue.flush();
    snapshot.items = [note("k1", "newer")];
    queue.markItemsDirty();
    const second = queue.flush();
    slow.resolve();
    await second;
    expect(order).toEqual(["first", "newer"]);
  });

  it("a failed viewport save doesn't block switching", async () => {
    const { handlers, queue } = setup();
    vi.mocked(handlers.saveViewport).mockRejectedValueOnce(new Error("nope"));
    queue.markViewDirty();
    expect(await queue.settle()).toBe(true);
  });

  it("does not resurrect edits for a canvas that was left (deleted)", async () => {
    const { snapshot, handlers, queue } = setup();
    const slow = deferred();
    vi.mocked(handlers.saveItems).mockReturnValueOnce(slow.promise);

    queue.markItemsDirty();
    const pending = queue.flush();
    await Promise.resolve(); // the save is in flight
    expect(handlers.saveItems).toHaveBeenCalledOnce();
    // Deleting the canvas resets the queue and selects another one.
    queue.reset();
    snapshot.canvasId = "canvas-b";
    slow.reject(new Error("Canvas not found"));

    expect(await pending).toBe(true);
    expect(queue.isDirty()).toBe(false);
  });

  it("tracks item edits until the server has them (regression)", async () => {
    // Guards a reload or tab close while a note edit is unsaved.
    const { handlers, queue } = setup();
    const slow = deferred();
    vi.mocked(handlers.saveItems).mockReturnValueOnce(slow.promise);

    expect(queue.hasUnsavedItems()).toBe(false);
    queue.markItemsDirty(); // typed, debounce not fired yet
    expect(queue.hasUnsavedItems()).toBe(true);
    const pending = queue.flush();
    expect(queue.isDirty()).toBe(false);
    expect(queue.hasUnsavedItems()).toBe(true); // still being sent
    slow.resolve();
    await pending;
    expect(queue.hasUnsavedItems()).toBe(false);

    // Panning or zooming alone doesn't count as unsaved work.
    queue.markViewDirty();
    expect(queue.hasUnsavedItems()).toBe(false);
  });

  it("an items save is done even if the view changed meanwhile (regression)", async () => {
    // The status used to stay on "Saving…" after a pan during a save.
    const { handlers, queue } = setup();
    const slow = deferred();
    vi.mocked(handlers.saveItems).mockReturnValueOnce(slow.promise);
    let unsavedWhenSaved: boolean | undefined;
    vi.mocked(handlers.onSaved).mockImplementation(() => {
      unsavedWhenSaved = queue.hasUnsavedItems();
    });

    queue.markItemsDirty();
    const pending = queue.flush();
    queue.markViewDirty(); // the user pans while the save is in flight
    slow.resolve();
    await pending;
    expect(unsavedWhenSaved).toBe(false);
  });

  it("a failed items save still counts as unsaved", async () => {
    const { handlers, queue } = setup();
    vi.mocked(handlers.saveItems).mockRejectedValueOnce(new Error("offline"));
    queue.markItemsDirty();
    expect(await queue.flush()).toBe(false);
    expect(queue.hasUnsavedItems()).toBe(true);
  });

  it("sends references (column, line ends) by server id, with style and data", async () => {
    const { snapshot, handlers, queue } = setup();
    vi.mocked(handlers.saveItems)
      .mockResolvedValueOnce({
        ok: true,
        version: 1,
        itemIds: ["srv-col", "srv-n"],
      })
      .mockResolvedValue({ ok: true, version: 2 });
    const col: CanvasItem = { ...note("local-col", "Col"), kind: "column" };
    snapshot.items = [
      col,
      { ...note("local-n", "in col"), parentItemId: "local-col" },
    ];
    queue.markItemsDirty();
    await queue.flush();
    const first = vi.mocked(handlers.saveItems).mock.calls[0]![0].items;
    expect(first[0]).toMatchObject({
      id: "local-col",
      parentItemId: null,
      style: {},
      data: {},
    });
    expect(first[1]).toMatchObject({
      id: "local-n",
      parentItemId: "local-col",
    });

    snapshot.items = [
      col,
      {
        ...note("local-n", "in col"),
        parentItemId: "local-col",
        style: { color: "red" },
      },
      {
        ...note("local-l", ""),
        kind: "connector",
        data: {
          from: { itemId: "local-n" },
          to: { itemId: "local-col" },
          label: "x",
        },
      },
    ];
    queue.markItemsDirty();
    await queue.flush();
    const second = vi.mocked(handlers.saveItems).mock.calls[1]![0].items;
    expect(second.map((i) => i.id)).toEqual(["srv-col", "srv-n", "local-l"]);
    expect(second[1]).toMatchObject({
      parentItemId: "srv-col",
      style: { color: "red" },
    });
    expect(second[2]!.data).toEqual({
      from: { itemId: "srv-n" },
      to: { itemId: "srv-col" },
      label: "x",
    });
  });

  it("compares references by position, style and data by value", () => {
    const a: CanvasItem[] = [
      { ...note("a1", ""), kind: "column" },
      { ...note("a2", "x"), parentItemId: "a1", style: { color: "red" } },
    ];
    const b: CanvasItem[] = [
      { ...note("b1", ""), kind: "column" },
      { ...note("b2", "x"), parentItemId: "b1", style: { color: "red" } },
    ];
    expect(sameItems(a, b)).toBe(true);
    expect(sameItems(a, [b[0]!, { ...b[1]!, parentItemId: null }])).toBe(false);
    expect(sameItems(a, [b[0]!, { ...b[1]!, style: { color: "blue" } }])).toBe(
      false,
    );
    expect(sameItems(a, [b[0]!, { ...b[1]!, data: { doc: 1 } }])).toBe(false);
  });
});
