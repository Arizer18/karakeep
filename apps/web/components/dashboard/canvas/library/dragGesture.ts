// Decides when a press on a library card becomes a drag. Mouse and pen drag
// once the pointer moves past a small threshold, so clicks stay clicks. Touch
// needs a long press first, so a swipe still scrolls the library; moving too
// far before the press completes gives the gesture back to scrolling.

export const DRAG_THRESHOLD_PX = 5;
export const LONG_PRESS_MS = 300;
/** How far a finger may wander while the long press is pending. */
export const LONG_PRESS_SLOP_PX = 10;

export type GestureStatus = "pending" | "dragging" | "aborted";

export type GestureEvent =
  /** Nothing changed. */
  | "none"
  /** The drag starts now. */
  | "start"
  /** The drag continues. */
  | "move"
  /** It wasn't a drag (touch scrolled before the long press). */
  | "abort";

export interface DragGesture {
  readonly status: GestureStatus;
  readonly pointerType: string;
  /** Pointer moved to (x, y). */
  move: (x: number, y: number) => GestureEvent;
  /** The long-press timer fired. Touch only; true if the drag starts now. */
  longPress: () => boolean;
  /** Whether releasing now should count as a click. */
  isClick: () => boolean;
}

export function createDragGesture(
  pointerType: string,
  startX: number,
  startY: number,
): DragGesture {
  const touch = pointerType === "touch";
  let status: GestureStatus = "pending";
  let moved = 0;

  const distance = (x: number, y: number) => Math.hypot(x - startX, y - startY);

  return {
    get status() {
      return status;
    },
    pointerType,
    move(x, y) {
      moved = Math.max(moved, distance(x, y));
      switch (status) {
        case "dragging":
          return "move";
        case "aborted":
          return "none";
        case "pending":
          if (touch) {
            if (moved > LONG_PRESS_SLOP_PX) {
              status = "aborted";
              return "abort";
            }
            return "none";
          }
          if (moved > DRAG_THRESHOLD_PX) {
            status = "dragging";
            return "start";
          }
          return "none";
      }
    },
    longPress() {
      if (!touch || status !== "pending") return false;
      status = "dragging";
      return true;
    },
    isClick() {
      return status === "pending" && moved <= DRAG_THRESHOLD_PX;
    },
  };
}
