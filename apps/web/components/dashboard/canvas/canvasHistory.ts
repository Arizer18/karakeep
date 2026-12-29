import type { CanvasItem } from "./canvasTypes";

const LIMIT = 100;
// Edits of the same kind (typing into one card) within this time are one
// undo step.
const COALESCE_MS = 1500;

/**
 * Undo/redo as snapshots of the item list. Item keys stay the same across
 * saves (the save queue maps them to server ids), so snapshots stay valid
 * after saving.
 */
export function createCanvasHistory() {
  let past: CanvasItem[][] = [];
  let future: CanvasItem[][] = [];
  let last: { tag: string; at: number } | null = null;

  return {
    /**
     * Records the state before an edit. Edits with the same `tag` in quick
     * succession share one step.
     */
    record(before: CanvasItem[], tag?: string) {
      const now = Date.now();
      if (tag && last?.tag === tag && now - last.at < COALESCE_MS) {
        last.at = now;
        return;
      }
      last = tag ? { tag, at: now } : null;
      if (past[past.length - 1] === before) return;
      past.push(before);
      if (past.length > LIMIT) past = past.slice(-LIMIT);
      future = [];
    },
    undo(current: CanvasItem[]): CanvasItem[] | null {
      const prev = past.pop();
      if (!prev) return null;
      future.push(current);
      last = null;
      return prev;
    },
    redo(current: CanvasItem[]): CanvasItem[] | null {
      const next = future.pop();
      if (!next) return null;
      past.push(current);
      last = null;
      return next;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    clear() {
      past = [];
      future = [];
      last = null;
    },
  };
}

export type CanvasHistory = ReturnType<typeof createCanvasHistory>;
