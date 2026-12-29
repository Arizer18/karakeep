import type { CanvasItem } from "./canvasTypes";
import { mapItemRefs } from "./canvasTypes";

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
  // The version the items are based on; left out for servers without
  // versions.
  baseVersion?: number;
}

/** The server's state of a canvas, with item keys set to the server ids. */
export interface CanvasLatest {
  version: number | undefined;
  items: CanvasItem[];
}

/** Local item edits that may not have reached the server. */
export interface CanvasDraft {
  canvasId: string;
  baseVersion: number | undefined;
  items: CanvasItem[];
  savedAt: number;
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

function getVersion(result: unknown): number | undefined {
  const version = (result as { version?: unknown } | null | undefined)?.version;
  return typeof version === "number" ? version : undefined;
}

export function isConflictError(e: unknown) {
  return (e as { data?: { code?: unknown } } | null)?.data?.code === "CONFLICT";
}

/**
 * An item's style, data and references, with references written as positions
 * in its list so that lists with different ids compare equal.
 */
function comparable(items: CanvasItem[]) {
  const index = new Map(items.map((item, i) => [item.key, `#${i}`]));
  return items.map((item) => {
    const mapped = mapItemRefs(item, (key) => index.get(key) ?? `?${key}`);
    return JSON.stringify([
      mapped.parentItemId ?? null,
      mapped.style ?? {},
      mapped.data ?? {},
    ]);
  });
}

/** Same content and stacking order, whatever the ids. */
export function sameItems(a: CanvasItem[], b: CanvasItem[]) {
  if (a.length !== b.length) return false;
  const ca = comparable(a);
  const cb = comparable(b);
  return a.every((item, i) => {
    const other = b[i]!;
    return (
      ca[i] === cb[i] &&
      item.bookmarkId === other.bookmarkId &&
      item.kind === other.kind &&
      item.x === other.x &&
      item.y === other.y &&
      item.width === other.width &&
      item.height === other.height &&
      item.content === other.content
    );
  });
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
  /** The server's current state of the canvas. */
  fetchLatest: (canvasId: string) => Promise<CanvasLatest>;
  /** Replace the local items with the server's (nothing unsaved is lost). */
  onAdopt: (canvasId: string, items: CanvasItem[]) => void;
  /** The canvas changed elsewhere while there are local edits. */
  onConflict: (canvasId: string) => void;
  /** Keep (or, with null, drop) this tab's copy of unacknowledged edits. */
  saveDraft: (canvasId: string, draft: CanvasDraft | null) => void;
  onSaving: () => void;
  onSaved: (canvasId: string) => void;
  onError: (canvasId: string, error: Error) => void;
}

/**
 * Serialized autosave for one canvas workspace. Saves run one after another
 * so an older payload can never land last, and each carries the version it
 * is based on. A failed items save stays dirty so the next flush (an edit, or
 * an explicit retry) sends it again.
 *
 * A rejected save (the canvas changed elsewhere) keeps the edits and stops
 * autosaving until the user reloads or keeps their version, unless the
 * server already has exactly these items.
 *
 * When the page is left, pending item edits go out with keepalive and are
 * also kept as a local draft until a save is acknowledged. On unload they are
 * sent right away instead of after earlier saves, since nothing queued runs
 * afterwards; if that gets one of them rejected, the draft still has the
 * edits.
 */
export function createCanvasSaveQueue(
  getSnapshot: () => CanvasSnapshot,
  getHandlers: () => CanvasSaveHandlers,
) {
  let itemsDirty = false;
  let viewDirty = false;
  let failed = false;
  let conflict = false;
  let itemSavesInFlight = 0;
  let version: number | undefined;
  let draftSaved = false;
  // Bumped whenever the queue starts over, so late results are ignored.
  let epoch = 0;
  let chain: Promise<unknown> = Promise.resolve();
  // Server ids of items added here, so later saves update them in place.
  // Loaded items use their server id as key already. Servers that don't
  // return ids just get the client keys, which they ignore.
  const serverIds = new Map<string, string>();

  const isDirty = () => itemsDirty || viewDirty;
  // Item edits that aren't on the server yet: pending, being sent, or
  // rejected and waiting for the user.
  const hasUnsavedItems = () => itemsDirty || itemSavesInFlight > 0;

  const writeDraft = (canvasId: string, draft: CanvasDraft) => {
    draftSaved = true;
    getHandlers().saveDraft(canvasId, draft);
  };
  const clearDraft = (canvasId: string) => {
    if (!draftSaved) return;
    draftSaved = false;
    getHandlers().saveDraft(canvasId, null);
  };

  const adopt = (canvasId: string, latest: CanvasLatest) => {
    version = latest.version;
    itemsDirty = false;
    failed = false;
    conflict = false;
    serverIds.clear();
    clearDraft(canvasId);
    getHandlers().onAdopt(canvasId, latest.items);
  };

  /** The server's state, or null if this canvas was left meanwhile. */
  const fetchLatest = async (canvasId: string) => {
    const ep = epoch;
    const latest = await getHandlers().fetchLatest(canvasId);
    return ep === epoch && getSnapshot().canvasId === canvasId ? latest : null;
  };

  const onRejected = async (canvasId: string) => {
    conflict = true;
    let latest: CanvasLatest | null = null;
    try {
      latest = await fetchLatest(canvasId);
      if (!latest) return;
    } catch {
      // Can't tell what changed: let the user decide.
    }
    const { items } = getSnapshot();
    if (latest && itemSavesInFlight === 0 && sameItems(latest.items, items)) {
      // The server already has exactly these items (e.g. a later save of
      // ours landed first): nothing to resolve.
      version = latest.version;
      latest.items.forEach((item, i) => {
        if (item.key !== items[i]!.key) serverIds.set(items[i]!.key, item.key);
      });
      itemsDirty = false;
      failed = false;
      conflict = false;
      clearDraft(canvasId);
      getHandlers().onSaved(canvasId);
      return;
    }
    getHandlers().onConflict(canvasId);
  };

  /** Queue saves for any dirty state; resolves false if items aren't saved. */
  const flush = (leaving?: CanvasLeaveReason): Promise<boolean> => {
    const { canvasId, items, view } = getSnapshot();
    const handlers = getHandlers();
    if (!canvasId) return chain.then(() => !failed && !conflict);
    if (leaving && hasUnsavedItems()) {
      writeDraft(canvasId, {
        canvasId,
        baseVersion: version,
        items,
        savedAt: Date.now(),
      });
    }
    if (itemsDirty && !conflict) {
      itemsDirty = false;
      const keys = items.map((item) => item.key);
      const ep = epoch;
      itemSavesInFlight++;
      handlers.onSaving();
      const send = async () => {
        if (conflict || ep !== epoch) {
          // Rejected meanwhile (or the canvas was reloaded): don't send.
          itemSavesInFlight--;
          if (ep === epoch) itemsDirty = true;
          return;
        }
        // Ids and the version are looked up when sending: an earlier save
        // may have just returned them.
        const payload: CanvasItemsSaveInput = {
          canvasId,
          items: items.map((item) => {
            // References use keys too: send the server's ids.
            const { key, ...rest } = mapItemRefs(item, (k) => serverIds.get(k));
            return {
              ...rest,
              id: serverIds.get(key) ?? key,
              parentItemId: rest.parentItemId ?? null,
              style: rest.style ?? {},
              data: rest.data ?? {},
            };
          }),
          ...(version === undefined ? {} : { baseVersion: version }),
        };
        try {
          const result = await handlers.saveItems(payload, {
            keepalive: !!leaving,
          });
          itemSavesInFlight--;
          if (ep !== epoch) return;
          getItemIds(result, keys.length)?.forEach((id, i) => {
            if (id !== keys[i]) serverIds.set(keys[i]!, id);
          });
          version = getVersion(result);
          failed = false;
          if (!hasUnsavedItems()) clearDraft(canvasId);
          handlers.onSaved(canvasId);
        } catch (e) {
          itemSavesInFlight--;
          // Keep the edits pending, unless the canvas was left meanwhile
          // (deleted, or reloaded from the server).
          if (ep !== epoch || getSnapshot().canvasId !== canvasId) {
            handlers.onError(canvasId, e as Error);
            return;
          }
          itemsDirty = true;
          if (isConflictError(e)) {
            if (!conflict) await onRejected(canvasId);
            return;
          }
          failed = true;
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
    return chain.then(() => !failed && !conflict);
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
    isConflict: () => conflict,
    /** The version the local items are based on. */
    version: () => version,
    /** The server id of an item, once it has one. */
    serverId: (key: string) => serverIds.get(key) ?? key,
    /**
     * Start over for a freshly loaded canvas (or none, after deleting one).
     * Restored local edits (a draft) are pending again: saved normally if
     * they are based on the loaded version, otherwise a conflict to resolve.
     */
    reset: (loadedVersion?: number, restored?: CanvasDraft) => {
      epoch++;
      itemsDirty = !!restored;
      viewDirty = false;
      failed = false;
      version = loadedVersion;
      conflict =
        !!restored &&
        (restored.baseVersion === undefined ||
          restored.baseVersion !== loadedVersion);
      draftSaved = false;
      serverIds.clear();
      // Keep them under this tab's draft until they are saved or discarded.
      if (restored) writeDraft(restored.canvasId, restored);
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
    /**
     * Adopt the server's state if the canvas changed elsewhere and there's
     * nothing unsaved here, e.g. when the tab regains focus.
     */
    checkForChanges: async () => {
      const { canvasId } = getSnapshot();
      if (!canvasId || conflict || hasUnsavedItems() || version === undefined) {
        return;
      }
      const latest = await fetchLatest(canvasId).catch(() => null);
      if (
        !latest ||
        latest.version === undefined ||
        latest.version === version ||
        conflict ||
        hasUnsavedItems()
      ) {
        return;
      }
      adopt(canvasId, latest);
    },
    /** Resolve a conflict by discarding the local edits. */
    reload: async () => {
      const { canvasId } = getSnapshot();
      if (!canvasId) return;
      const latest = await fetchLatest(canvasId);
      if (latest) adopt(canvasId, latest);
    },
    /**
     * Resolve a conflict by overwriting the latest version with the local
     * edits. The save is based on the version fetched now, so if the canvas
     * changes again in between, it is rejected and the conflict comes back.
     */
    keepMine: async (): Promise<boolean> => {
      const { canvasId } = getSnapshot();
      if (!canvasId) return false;
      const latest = await fetchLatest(canvasId);
      if (!latest) return false;
      version = latest.version;
      conflict = false;
      failed = false;
      itemsDirty = true;
      return flush();
    },
  };
}

export type CanvasSaveQueue = ReturnType<typeof createCanvasSaveQueue>;
