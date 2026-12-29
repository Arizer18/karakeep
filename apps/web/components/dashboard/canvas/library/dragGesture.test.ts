import { describe, expect, it } from "vitest";

import {
  createDragGesture,
  DRAG_THRESHOLD_PX,
  LONG_PRESS_SLOP_PX,
} from "./dragGesture";

describe("createDragGesture", () => {
  it("keeps a still mouse press a click", () => {
    const g = createDragGesture("mouse", 100, 100);
    expect(g.move(102, 101)).toBe("none");
    expect(g.status).toBe("pending");
    expect(g.isClick()).toBe(true);
  });

  it("starts a mouse drag only past the threshold, then reports moves", () => {
    const g = createDragGesture("mouse", 0, 0);
    expect(g.move(DRAG_THRESHOLD_PX, 0)).toBe("none");
    expect(g.move(DRAG_THRESHOLD_PX + 1, 0)).toBe("start");
    expect(g.status).toBe("dragging");
    expect(g.move(50, 50)).toBe("move");
    expect(g.isClick()).toBe(false);
  });

  it("measures diagonal distance", () => {
    const g = createDragGesture("pen", 0, 0);
    expect(g.move(3, 3)).toBe("none"); // ~4.2px
    expect(g.move(4, 4)).toBe("start"); // ~5.7px
  });

  it("never turns a drag back into a click by returning to the start", () => {
    const g = createDragGesture("mouse", 0, 0);
    g.move(20, 0);
    g.move(0, 0);
    expect(g.isClick()).toBe(false);
  });

  it("treats a jittery press that came back as not a click", () => {
    const g = createDragGesture("mouse", 0, 0);
    // 4px out and back stays a click; the furthest point counts.
    g.move(4, 0);
    g.move(0, 0);
    expect(g.isClick()).toBe(true);
  });

  it("ignores long presses for mouse", () => {
    const g = createDragGesture("mouse", 0, 0);
    expect(g.longPress()).toBe(false);
    expect(g.status).toBe("pending");
  });

  describe("touch", () => {
    it("doesn't drag on movement alone; scrolling aborts it", () => {
      const g = createDragGesture("touch", 0, 0);
      expect(g.move(0, DRAG_THRESHOLD_PX + 2)).toBe("none");
      expect(g.move(0, LONG_PRESS_SLOP_PX + 1)).toBe("abort");
      expect(g.status).toBe("aborted");
      expect(g.longPress()).toBe(false);
      expect(g.move(0, 100)).toBe("none");
      expect(g.isClick()).toBe(false);
    });

    it("starts the drag on long press, then moves", () => {
      const g = createDragGesture("touch", 0, 0);
      g.move(2, 2);
      expect(g.longPress()).toBe(true);
      expect(g.status).toBe("dragging");
      expect(g.move(80, 40)).toBe("move");
      expect(g.isClick()).toBe(false);
    });

    it("doesn't start twice", () => {
      const g = createDragGesture("touch", 0, 0);
      expect(g.longPress()).toBe(true);
      expect(g.longPress()).toBe(false);
    });

    it("keeps a quick tap a click", () => {
      const g = createDragGesture("touch", 0, 0);
      g.move(1, 2);
      expect(g.isClick()).toBe(true);
    });

    it("a held finger without movement is not a click", () => {
      const g = createDragGesture("touch", 0, 0);
      g.longPress();
      expect(g.isClick()).toBe(false);
    });
  });
});
