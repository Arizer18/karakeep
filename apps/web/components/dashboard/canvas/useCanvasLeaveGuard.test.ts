// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CanvasItem } from "./CanvasItemView";
import type { CanvasSaveHandlers, CanvasSnapshot } from "./canvasSaveQueue";
import { createCanvasSaveQueue } from "./canvasSaveQueue";
import { useCanvasLeaveGuard } from "./useCanvasLeaveGuard";

const note: CanvasItem = {
  key: "k1",
  bookmarkId: null,
  kind: "note",
  x: 0,
  y: 0,
  width: 200,
  height: 120,
  content: "hello",
};

function setup() {
  const snapshot: CanvasSnapshot = {
    canvasId: "canvas-a",
    items: [note],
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
  const hook = renderHook(() => useCanvasLeaveGuard(queue));
  return { handlers, queue, hook };
}

/** Whether the page would show the "leave site?" prompt. */
function beforeUnloadWarns() {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

afterEach(() => setVisibility("visible"));

describe("useCanvasLeaveGuard", () => {
  it("warns only while item edits are unsaved", async () => {
    const { queue } = setup();
    expect(beforeUnloadWarns()).toBe(false);

    queue.markViewDirty(); // panning doesn't count
    expect(beforeUnloadWarns()).toBe(false);

    queue.markItemsDirty();
    expect(beforeUnloadWarns()).toBe(true);

    expect(await queue.flush()).toBe(true);
    expect(beforeUnloadWarns()).toBe(false); // saved
  });

  it("keeps warning after a failed save until it is retried", async () => {
    const { handlers, queue } = setup();
    vi.mocked(handlers.saveItems).mockRejectedValueOnce(new Error("offline"));
    queue.markItemsDirty();
    expect(await queue.flush()).toBe(false);
    expect(beforeUnloadWarns()).toBe(true);

    expect(await queue.flush()).toBe(true);
    expect(beforeUnloadWarns()).toBe(false);
  });

  it("doesn't save on its own when warning", () => {
    const { handlers, queue } = setup();
    queue.markItemsDirty();
    beforeUnloadWarns();
    // Staying on the page leaves it to the debounced autosave; leaving sends
    // the edits on pagehide.
    expect(handlers.saveItems).not.toHaveBeenCalled();
  });

  it("sends pending edits with keepalive on pagehide", () => {
    const { handlers, queue } = setup();
    queue.markItemsDirty();
    window.dispatchEvent(new Event("pagehide"));
    expect(handlers.saveItems).toHaveBeenCalledExactlyOnceWith(
      {
        canvasId: "canvas-a",
        items: [expect.objectContaining({ content: "hello" })],
      },
      { keepalive: true },
    );
  });

  it("sends pending edits with keepalive once when the page is hidden", async () => {
    const { handlers, queue } = setup();
    queue.markItemsDirty();
    setVisibility("hidden");
    await queue.settle();
    // A later pagehide or autosave has nothing left to send.
    window.dispatchEvent(new Event("pagehide"));
    await queue.flush();
    expect(handlers.saveItems).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { keepalive: true },
    );
  });

  it("does nothing on leave when everything is saved", () => {
    const { handlers } = setup();
    setVisibility("hidden");
    window.dispatchEvent(new Event("pagehide"));
    expect(handlers.saveItems).not.toHaveBeenCalled();
  });

  it("saves normally on unmount", async () => {
    const { handlers, queue, hook } = setup();
    queue.markItemsDirty();
    hook.unmount();
    await queue.settle();
    expect(handlers.saveItems).toHaveBeenCalledWith(expect.anything(), {
      keepalive: false,
    });
    // Listeners are gone.
    queue.markItemsDirty();
    expect(beforeUnloadWarns()).toBe(false);
  });
});
