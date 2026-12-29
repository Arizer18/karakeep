import { create } from "zustand";

// Pointer-driven drag and drop between the bookmark library panel and the
// canvas. The library starts a drag, the canvas registers itself as the drop
// target; a single overlay renders the preview that follows the pointer.
// Pointer events (not HTML5 drag and drop) so it works with touch and the
// preview can be styled freely.

export interface LibraryDragPayload {
  kind: "bookmark";
  bookmarkId: string;
  preview: {
    title: string;
    imageUrl: string | null;
    subtitle: string | null;
  };
}

export interface CanvasDropTarget {
  element: HTMLElement;
  /** Called on release over `element`, with viewport coordinates. */
  onDrop: (
    payload: LibraryDragPayload,
    clientX: number,
    clientY: number,
  ) => void;
}

interface CanvasDndState {
  payload: LibraryDragPayload | null;
  pointer: { x: number; y: number } | null;
  /** Whether the pointer is over the registered drop target. */
  overTarget: boolean;
  target: CanvasDropTarget | null;
  registerTarget: (target: CanvasDropTarget | null) => void;
  start: (payload: LibraryDragPayload, x: number, y: number) => void;
  move: (x: number, y: number) => void;
  /** Ends the drag; drops on the target if the pointer is over it. */
  end: (x: number, y: number) => void;
  cancel: () => void;
}

function isOver(target: CanvasDropTarget | null, x: number, y: number) {
  if (!target) return false;
  const r = target.element.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

export const useCanvasDnd = create<CanvasDndState>((set, get) => ({
  payload: null,
  pointer: null,
  overTarget: false,
  target: null,
  registerTarget: (target) => set({ target }),
  start: (payload, x, y) =>
    set({ payload, pointer: { x, y }, overTarget: isOver(get().target, x, y) }),
  move: (x, y) => {
    if (!get().payload) return;
    set({ pointer: { x, y }, overTarget: isOver(get().target, x, y) });
  },
  end: (x, y) => {
    const { payload, target } = get();
    set({ payload: null, pointer: null, overTarget: false });
    if (payload && target && isOver(target, x, y)) {
      target.onDrop(payload, x, y);
    }
  },
  cancel: () => set({ payload: null, pointer: null, overTarget: false }),
}));
