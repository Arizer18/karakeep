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
  items: (Omit<CanvasItem, "key"> & { id: string })[];
}

/** Server item ids in payload order, if the server returned them. */
function getItemIds(result: unknown, count: number): string[] | null {
  const ids = (result as { itemIds?: unknown } | null | undefined)?.itemIds;
  return Array.isArray(ids) &&
    ids.length === count &&
    ids.every((id) => typeof id === "string")
    ? ids
    : null;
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
  // Server ids of items added here, so later saves update them in place.
  // Loaded items use their server id as key already. Servers that don't
  // return ids just get the client keys, which they ignore.
  const serverIds = new Map<string, string>();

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
      const keys = items.map((item) => item.key);
      itemSavesInFlight++;
      handlers.onSaving();
      const send = async () => {
        // Ids are looked up when sending: an earlier save may have just
        // returned the ids of items added since.
        const payload = {
          canvasId,
          items: items.map(({ key, ...item }) => ({
            ...item,
            id: serverIds.get(key) ?? key,
          })),
        };
        try {
          const result = await handlers.saveItems(payload, {
            keepalive: !!leaving,
          });
          getItemIds(result, keys.length)?.forEach((id, i) => {
            if (id !== keys[i]) serverIds.set(keys[i]!, id);
          });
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
      serverIds.clear();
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
