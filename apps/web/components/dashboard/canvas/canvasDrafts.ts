import type { CanvasItem } from "./CanvasItemView";
import type { CanvasDraft, CanvasLatest } from "./canvasSaveQueue";
import { sameItems } from "./canvasSaveQueue";

// Each tab keeps its own draft per canvas, so a tab that saves fine never
// drops another tab's unacknowledged edits.
const PREFIX = "karakeep:canvasDraft:";
const draftKey = (canvasId: string, tabId: string) =>
  `${PREFIX}${canvasId}:${tabId}`;

export function writeCanvasDraft(
  storage: Storage,
  tabId: string,
  canvasId: string,
  draft: CanvasDraft | null,
) {
  try {
    if (draft) {
      storage.setItem(draftKey(canvasId, tabId), JSON.stringify(draft));
    } else {
      storage.removeItem(draftKey(canvasId, tabId));
    }
  } catch {
    // Storage full or unavailable: the leave warning still applies.
  }
}

/** Take (remove) the newest draft any tab left behind for this canvas. */
export function takeCanvasDraft(
  storage: Storage,
  canvasId: string,
): CanvasDraft | null {
  let newest: { key: string; draft: CanvasDraft } | null = null;
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(`${PREFIX}${canvasId}:`)) continue;
      const draft = JSON.parse(storage.getItem(key) ?? "null") as CanvasDraft;
      if (draft?.canvasId === canvasId && Array.isArray(draft.items)) {
        if (!newest || draft.savedAt > newest.draft.savedAt) {
          newest = { key, draft };
        }
      }
    }
    if (newest) storage.removeItem(newest.key);
  } catch {
    return null;
  }
  return newest?.draft ?? null;
}

/**
 * What to load for a canvas, given a draft left behind: the server's items if
 * they already contain the draft, otherwise the draft (to save, or to resolve
 * as a conflict if the canvas changed since).
 */
export function itemsToLoad(
  latest: CanvasLatest,
  draft: CanvasDraft | null,
): { items: CanvasItem[]; restored?: CanvasDraft } {
  if (!draft || sameItems(draft.items, latest.items)) {
    return { items: latest.items };
  }
  return { items: draft.items, restored: draft };
}
