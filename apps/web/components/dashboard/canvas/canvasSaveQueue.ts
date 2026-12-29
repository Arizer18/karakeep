import type { CanvasItem } from "./CanvasItemView";

export interface CanvasView {
  x: number;
  y: number;
  zoom: number;
}

export interface CanvasSnapshot {
  canvasId: string;
  items: CanvasItem[];
  view: CanvasView;
}

export interface CanvasItemsSaveInput {
  canvasId: string;
  items: Omit<CanvasItem, "key">[];
}

/**
 * Why a flush happens while leaving: the page was hidden (it may be frozen or
 * discarded next) or it is unloading (nothing after this runs).
 */
export type CanvasLeaveReason = "hidden" | "unload";

export interface CanvasSaveHandlers {
  /** keepalive: send it so that it survives the page going away. */
  saveItems: (
    input: CanvasItemsSaveInput,
    options: { keepalive: boolean },
  ) => Promise<unknown>;
  saveViewport: (input: {
    canvasId: string;
    viewportX: number;
    viewportY: number;
    zoom: number;
  }) => Promise<unknown>;
  onSaving: () => void;
  onSaved: (canvasId: string) => void;
  onError: (canvasId: string, error: Error) => void;
}

/**
 * Serialized autosave for one canvas workspace. Saves run one after another
 * so an older payload can never land last. A failed items save stays dirty so
 * the next flush (an edit, or an explicit retry) sends it again.
 *
 * When the page is left, pending item edits go out with keepalive. On unload
 * they are sent right away instead of after earlier saves, since nothing
 * queued runs afterwards.
 */
export function createCanvasSaveQueue(
  getSnapshot: () => CanvasSnapshot,
  getHandlers: () => CanvasSaveHandlers,
) {
  let itemsDirty = false;
  let viewDirty = false;
  let failed = false;
  let itemSavesInFlight = 0;
  let chain: Promise<unknown> = Promise.resolve();

  const isDirty = () => itemsDirty || viewDirty;
  // Item edits that aren't on the server yet: pending or still being sent.
  const hasUnsavedItems = () => itemsDirty || itemSavesInFlight > 0;

  /** Queue saves for any dirty state; resolves false if the items save failed. */
  const flush = (leaving?: CanvasLeaveReason): Promise<boolean> => {
    const { canvasId, items, view } = getSnapshot();
    const handlers = getHandlers();
    if (!canvasId) return chain.then(() => !failed);
    if (itemsDirty) {
      itemsDirty = false;
      const payload = {
        canvasId,
        items: items.map(({ key: _key, ...item }) => item),
      };
      itemSavesInFlight++;
      handlers.onSaving();
      const send = async () => {
        try {
          await handlers.saveItems(payload, { keepalive: !!leaving });
          itemSavesInFlight--;
          failed = false;
          handlers.onSaved(canvasId);
        } catch (e) {
          itemSavesInFlight--;
          // Keep the edits pending, unless the canvas was deleted meanwhile.
          if (getSnapshot().canvasId === canvasId) {
            itemsDirty = true;
            failed = true;
          }
          handlers.onError(canvasId, e as Error);
        }
      };
      if (leaving === "unload") {
        const sent = send();
        chain = chain.then(() => sent);
      } else {
        chain = chain.then(send);
      }
    }
    if (viewDirty) {
      viewDirty = false;
      const payload = {
        canvasId,
        viewportX: view.x,
        viewportY: view.y,
        zoom: view.zoom,
      };
      chain = chain.then(() =>
        handlers.saveViewport(payload).catch(() => {
          // The viewport is a convenience; don't block on it.
        }),
      );
    }
    return chain.then(() => !failed);
  };

  return {
    markItemsDirty: () => {
      itemsDirty = true;
    },
    markViewDirty: () => {
      viewDirty = true;
    },
    isDirty,
    hasUnsavedItems,
    /** Forget pending state, e.g. after loading a canvas or deleting it. */
    reset: () => {
      itemsDirty = false;
      viewDirty = false;
      failed = false;
    },
    flush,
    /**
     * Wait until everything, including edits made while saving, is saved.
     * Resolves false (with the edits still pending) if a save failed.
     */
    settle: async (): Promise<boolean> => {
      do {
        if (!(await flush())) return false;
      } while (isDirty());
      return true;
    },
  };
}

export type CanvasSaveQueue = ReturnType<typeof createCanvasSaveQueue>;
