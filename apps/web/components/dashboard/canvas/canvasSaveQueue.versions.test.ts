import { describe, expect, it, vi } from "vitest";

import type { CanvasItem } from "./CanvasItemView";
import type {
  CanvasItemsSaveInput,
  CanvasSaveHandlers,
  CanvasSnapshot,
} from "./canvasSaveQueue";
import { createCanvasSaveQueue } from "./canvasSaveQueue";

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
  const promise = new Promise<void>((res) => (resolve = res));
  return { promise, resolve };
}

/** Behaves like canvases.save/get: rejects saves based on an old version. */
function fakeServer(items: CanvasItem[]) {
  const state = { version: 1, items, nextId: 1 };
  return {
    state,
    save(input: CanvasItemsSaveInput) {
      if (
        input.baseVersion !== undefined &&
        input.baseVersion !== state.version
      ) {
        throw Object.assign(new Error("The canvas was changed elsewhere"), {
          data: { code: "CONFLICT" },
        });
      }
      const known = new Set(state.items.map((i) => i.key));
      const itemIds = input.items.map((i) =>
        known.has(i.id) ? i.id : `srv-${state.nextId++}`,
      );
      state.items = input.items.map(({ id: _id, ...i }, n) => ({
        ...i,
        key: itemIds[n]!,
      }));
      state.version++;
      return { ok: true, version: state.version, itemIds };
    },
    /** Another tab or device saves. */
    externalEdit(content: string) {
      state.items = [note(state.items[0]?.key ?? "srv-x", content)];
      state.version++;
    },
    latest: () => ({
      version: state.version,
      items: state.items.map((i) => ({ ...i })),
    }),
  };
}

function setup() {
  const server = fakeServer([note("k1", "loaded")]);
  const snapshot: CanvasSnapshot = {
    canvasId: "canvas-a",
    items: [note("k1", "loaded")],
    view: { x: 0, y: 0, zoom: 1 },
  };
  const handlers: CanvasSaveHandlers = {
    saveItems: vi.fn(async (input: CanvasItemsSaveInput) => server.save(input)),
    saveViewport: vi.fn().mockResolvedValue({ ok: true }),
    fetchLatest: vi.fn(async () => server.latest()),
    onAdopt: vi.fn((_id: string, items: CanvasItem[]) => {
      snapshot.items = items;
    }),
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
  queue.reset(1);
  const edit = (content: string) => {
    snapshot.items = [note("k1", content)];
    queue.markItemsDirty();
  };
  const sentVersions = () =>
    vi.mocked(handlers.saveItems).mock.calls.map(([i]) => i.baseVersion);
  return { server, snapshot, handlers, queue, edit, sentVersions };
}

describe("canvas versions", () => {
  it("sends the loaded version, then each saved one", async () => {
    const { queue, edit, sentVersions } = setup();
    edit("one");
    await queue.flush();
    edit("two");
    await queue.flush();
    expect(sentVersions()).toEqual([1, 2]);
  });

  it("sends no version to servers without versions", async () => {
    const { handlers, queue, edit, sentVersions } = setup();
    vi.mocked(handlers.saveItems).mockResolvedValue({ ok: true });
    queue.reset(undefined);
    edit("one");
    await queue.flush();
    edit("two");
    await queue.flush();
    expect(sentVersions()).toEqual([undefined, undefined]);
    expect(
      "baseVersion" in vi.mocked(handlers.saveItems).mock.calls[0]![0],
    ).toBe(false);
  });

  it("a conflict with local edits keeps them and stops autosave", async () => {
    const { server, handlers, queue, edit, snapshot } = setup();
    server.externalEdit("from elsewhere");
    edit("mine");
    expect(await queue.flush()).toBe(false);
    expect(handlers.onConflict).toHaveBeenCalledOnce();
    expect(handlers.onError).not.toHaveBeenCalled();
    expect(queue.isConflict()).toBe(true);
    expect(queue.hasUnsavedItems()).toBe(true); // the leave warning stays on
    expect(snapshot.items[0]!.content).toBe("mine");

    // More edits aren't sent until the conflict is resolved.
    edit("mine, more");
    await queue.flush();
    expect(handlers.saveItems).toHaveBeenCalledTimes(1);
    expect(server.state.items[0]!.content).toBe("from elsewhere");
  });

  it("a conflict without local edits is resolved silently", async () => {
    const { server, handlers, queue, edit } = setup();
    // Elsewhere, the very same change was made.
    server.externalEdit("same");
    edit("same");
    expect(await queue.flush()).toBe(true);
    expect(handlers.onConflict).not.toHaveBeenCalled();
    expect(queue.hasUnsavedItems()).toBe(false);
    edit("next");
    await queue.flush();
    expect(server.state.items[0]!.content).toBe("next");
  });

  it("reload discards the local edits and continues from the latest", async () => {
    const { server, handlers, queue, edit, snapshot } = setup();
    server.externalEdit("theirs");
    edit("mine");
    await queue.flush();
    await queue.reload();
    expect(handlers.onAdopt).toHaveBeenCalled();
    expect(snapshot.items[0]!.content).toBe("theirs");
    expect(queue.isConflict()).toBe(false);
    expect(queue.hasUnsavedItems()).toBe(false);
    edit("after reload");
    expect(await queue.flush()).toBe(true);
    expect(server.state.items[0]!.content).toBe("after reload");
  });

  it("keep mine overwrites the version it just fetched", async () => {
    const { server, handlers, queue, edit, sentVersions } = setup();
    server.externalEdit("theirs");
    edit("mine");
    await queue.flush();
    expect(await queue.keepMine()).toBe(true);
    expect(server.state.items[0]!.content).toBe("mine");
    // Based on the fetched version, not sent without one.
    expect(sentVersions()).toEqual([1, 2]);
    expect(handlers.onConflict).toHaveBeenCalledOnce();
  });

  it("keep mine shows the conflict again if it changed again", async () => {
    const { server, handlers, queue, edit } = setup();
    server.externalEdit("theirs");
    edit("mine");
    await queue.flush();
    // Another change lands between fetching the latest and saving.
    vi.mocked(handlers.fetchLatest).mockImplementationOnce(async () => {
      const latest = server.latest();
      server.externalEdit("theirs again");
      return latest;
    });
    expect(await queue.keepMine()).toBe(false);
    expect(handlers.onConflict).toHaveBeenCalledTimes(2);
    expect(server.state.items[0]!.content).toBe("theirs again");
    expect(queue.hasUnsavedItems()).toBe(true);
    // Trying again without interference works.
    expect(await queue.keepMine()).toBe(true);
    expect(server.state.items[0]!.content).toBe("mine");
  });

  it("adopts changes made elsewhere when there's nothing unsaved", async () => {
    const { server, handlers, queue, edit, snapshot } = setup();
    await queue.checkForChanges();
    expect(handlers.onAdopt).not.toHaveBeenCalled(); // same version

    server.externalEdit("theirs");
    await queue.checkForChanges();
    expect(snapshot.items[0]!.content).toBe("theirs");
    // Saves continue from the adopted version.
    edit("mine");
    expect(await queue.flush()).toBe(true);

    // With unsaved edits, nothing is replaced; the save will tell.
    server.externalEdit("theirs 2");
    edit("unsaved");
    vi.mocked(handlers.onAdopt).mockClear();
    await queue.checkForChanges();
    expect(handlers.onAdopt).not.toHaveBeenCalled();
    expect(snapshot.items[0]!.content).toBe("unsaved");
  });

  it("doesn't adopt if an edit is made while checking", async () => {
    const { server, handlers, queue, edit, snapshot } = setup();
    server.externalEdit("theirs");
    const gate = deferred();
    vi.mocked(handlers.fetchLatest).mockImplementationOnce(async () => {
      await gate.promise;
      return server.latest();
    });
    const checking = queue.checkForChanges();
    edit("typed meanwhile");
    gate.resolve();
    await checking;
    expect(handlers.onAdopt).not.toHaveBeenCalled();
    expect(snapshot.items[0]!.content).toBe("typed meanwhile");
  });

  describe("an older save finishing after a newer one (unload)", () => {
    // An autosave is in flight when the page unloads; the final save goes
    // out right away with the same base version, so one of them is rejected.
    async function race(order: "newerFirst" | "olderFirst") {
      const ctx = setup();
      const { server, handlers, queue, edit } = ctx;
      const older = deferred();
      vi.mocked(handlers.saveItems).mockImplementationOnce(async (input) => {
        await older.promise;
        return server.save(input);
      });
      if (order === "olderFirst") {
        // The final save arrives after the older one.
        vi.mocked(handlers.saveItems).mockImplementationOnce(async (input) => {
          older.resolve();
          await new Promise((r) => setTimeout(r, 0));
          return server.save(input);
        });
      }
      edit("older");
      const first = queue.flush();
      await Promise.resolve();
      edit("newer");
      const final = queue.flush("unload");
      if (order === "newerFirst") {
        await new Promise((r) => setTimeout(r, 0));
        older.resolve();
      }
      await Promise.all([first, final]);
      return ctx;
    }

    it("newer accepted, older rejected: nothing to resolve", async () => {
      const { server, handlers, queue } = await race("newerFirst");
      expect(server.state.items[0]!.content).toBe("newer");
      expect(handlers.onConflict).not.toHaveBeenCalled();
      expect(queue.hasUnsavedItems()).toBe(false);
      // The draft written on unload is cleared once acknowledged.
      expect(vi.mocked(handlers.saveDraft).mock.lastCall![1]).toBeNull();
    });

    it("older accepted, newer rejected: the newer edits stay recoverable", async () => {
      const { server, handlers, queue } = await race("olderFirst");
      expect(server.state.items[0]!.content).toBe("older");
      // If the page is still there, the user is asked...
      expect(handlers.onConflict).toHaveBeenCalledOnce();
      expect(queue.hasUnsavedItems()).toBe(true);
      // ...and if it's gone, the draft has the newer edits.
      const drafts = vi.mocked(handlers.saveDraft).mock.calls;
      expect(drafts).toHaveLength(1);
      expect(drafts[0]![1]).toMatchObject({
        canvasId: "canvas-a",
        baseVersion: 1,
        items: [expect.objectContaining({ content: "newer" })],
      });
    });
  });

  it("keeps a draft while leaving until the save is acknowledged", async () => {
    const { handlers, queue, edit } = setup();
    const gate = deferred();
    const save = vi.mocked(handlers.saveItems);
    const real = save.getMockImplementation()!;
    save.mockImplementationOnce(async (input, options) => {
      await gate.promise;
      return real(input, options);
    });
    edit("leaving");
    const leaving = queue.flush("hidden");
    expect(handlers.saveDraft).toHaveBeenCalledWith(
      "canvas-a",
      expect.objectContaining({ baseVersion: 1 }),
    );
    gate.resolve();
    await leaving;
    expect(handlers.saveDraft).toHaveBeenLastCalledWith("canvas-a", null);

    // Leaving with nothing unsaved writes no draft.
    vi.mocked(handlers.saveDraft).mockClear();
    await queue.flush("unload");
    expect(handlers.saveDraft).not.toHaveBeenCalled();
  });

  it("restored drafts save normally, or conflict if the canvas changed", async () => {
    const { server, handlers, queue, snapshot } = setup();
    const draft = (baseVersion: number) => ({
      canvasId: "canvas-a",
      baseVersion,
      items: [note("k1", "restored")],
      savedAt: 1,
    });

    snapshot.items = draft(1).items;
    queue.reset(1, draft(1));
    expect(queue.isConflict()).toBe(false);
    expect(await queue.flush()).toBe(true);
    expect(server.state.items[0]!.content).toBe("restored");
    expect(handlers.saveDraft).toHaveBeenLastCalledWith("canvas-a", null);

    snapshot.items = [note("k1", "restored, old base")];
    queue.reset(server.state.version, draft(1));
    expect(queue.isConflict()).toBe(true);
    expect(queue.hasUnsavedItems()).toBe(true);
    expect(await queue.keepMine()).toBe(true);
    expect(server.state.items[0]!.content).toBe("restored, old base");
  });
});
