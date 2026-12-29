import { describe, expect, it } from "vitest";

import type { CanvasItem } from "./canvasTypes";
import {
  connectorGeometry,
  edgePoint,
  findFreeSpot,
  intersects,
} from "./canvasGeometry";
import { createCanvasHistory } from "./canvasHistory";
import {
  cloneClip,
  copyItems,
  deleteItems,
  groupIntoColumn,
  moveIntoColumn,
  moveItems,
  moveLayer,
} from "./canvasItemOps";
import {
  COLUMN_HEADER,
  COLUMN_PAD,
  columnDropSlot,
  indexItems,
  layoutItems,
  renderOrder,
} from "./canvasLayout";

const card = (key: string, x = 0, y = 0, extra: Partial<CanvasItem> = {}) =>
  ({
    key,
    bookmarkId: null,
    kind: "note",
    x,
    y,
    width: 100,
    height: 50,
    content: key,
    parentItemId: null,
    style: {},
    data: {},
    ...extra,
  }) as CanvasItem;

const column = (key: string, x = 0, y = 0) =>
  card(key, x, y, { kind: "column", width: 200, height: 120 });

const line = (key: string, from: string, to: string) =>
  card(key, 0, 0, {
    kind: "connector",
    width: 0,
    height: 0,
    data: { from: { itemId: from }, to: { itemId: to } },
  });

describe("geometry", () => {
  it("finds where a line leaves a card", () => {
    const box = { x: 0, y: 0, width: 100, height: 50 };
    expect(edgePoint(box, { x: 500, y: 25 })).toEqual({ x: 100, y: 25 });
    expect(edgePoint(box, { x: 50, y: -100 })).toEqual({ x: 50, y: 0 });
  });

  it("attaches line ends to edges, anchors and free points", () => {
    const boxes = new Map([
      ["a", { x: 0, y: 0, width: 100, height: 100 }],
      ["b", { x: 300, y: 0, width: 100, height: 100 }],
    ]);
    const g = connectorGeometry(
      { from: { itemId: "a" }, to: { itemId: "b" } },
      (k) => boxes.get(k),
    );
    expect(g.a).toEqual({ x: 100, y: 50 });
    expect(g.b).toEqual({ x: 300, y: 50 });
    const anchored = connectorGeometry(
      {
        from: { itemId: "a", anchor: { x: 0, y: 0 } },
        to: { point: { x: 9, y: 9 } },
      },
      (k) => boxes.get(k),
    );
    expect(anchored.a).toEqual({ x: 0, y: 0 });
    expect(anchored.b).toEqual({ x: 9, y: 9 });
    // A curve passes through its handle.
    const curved = connectorGeometry(
      {
        from: { point: { x: 0, y: 0 } },
        to: { point: { x: 100, y: 0 } },
        curve: { x: 50, y: 50 },
      },
      () => undefined,
    );
    expect(curved.control).toEqual({ x: 50, y: 100 });
    expect(curved.mid).toEqual({ x: 50, y: 50 });
  });

  it("finds a free spot near the centre", () => {
    const taken = [{ x: -60, y: -60, width: 120, height: 120 }];
    const spot = findFreeSpot(taken, { x: 0, y: 0 }, 100, 100);
    expect(intersects({ ...spot, width: 100, height: 100 }, taken[0]!)).toBe(
      false,
    );
    expect(findFreeSpot([], { x: 0, y: 0 }, 100, 100)).toEqual({
      x: -50,
      y: -50,
    });
  });
});

describe("columns", () => {
  it("stacks cards in their column and grows it", () => {
    const items = layoutItems([
      column("c", 10, 20),
      card("a", 500, 500, { parentItemId: "c" }),
      card("b", 0, 0, { parentItemId: "c", height: 80 }),
      card("free", 900, 900),
    ]);
    expect(items[1]).toMatchObject({
      x: 10 + COLUMN_PAD,
      y: 20 + COLUMN_HEADER,
      width: 200 - 2 * COLUMN_PAD,
    });
    expect(items[2]!.y).toBe(20 + COLUMN_HEADER + 50 + 10);
    expect(items[0]!.height).toBe(COLUMN_HEADER + 50 + 10 + 80 + COLUMN_PAD);
    expect(items[3]).toMatchObject({ x: 900, y: 900 });
    // Stable when nothing changes.
    expect(layoutItems(items)).toBe(items);
    // Cards being dragged don't take space; collapsed columns are just a header.
    const floating = layoutItems(items, new Set(["a"]));
    expect(floating[2]!.y).toBe(20 + COLUMN_HEADER);
    const collapsed = layoutItems([
      { ...items[0]!, style: { collapsed: true } },
      ...items.slice(1),
    ]);
    expect(collapsed[0]!.height).toBe(COLUMN_HEADER);
  });

  it("drops membership of anything that isn't a column", () => {
    const items = layoutItems([
      card("x"),
      card("a", 0, 0, { parentItemId: "x" }),
    ]);
    expect(items[1]!.parentItemId).toBeNull();
  });

  it("orders cards after their column, and inserts at the drop slot", () => {
    let items = layoutItems([
      card("a", 0, 0, { parentItemId: "c" }),
      column("c"),
      card("top", 300, 0),
      card("b", 0, 0, { parentItemId: "c" }),
    ]);
    expect(renderOrder(items, indexItems(items)).map((i) => i.key)).toEqual([
      "c",
      "a",
      "b",
      "top",
    ]);
    const slot = columnDropSlot(
      indexItems(items),
      items[1]!,
      COLUMN_HEADER + 60,
      new Set(),
    );
    expect(slot.index).toBe(1);
    items = layoutItems(
      moveIntoColumn(items, new Set(["top"]), "c", slot.index),
    );
    const order = renderOrder(items, indexItems(items)).map((i) => i.key);
    expect(order).toEqual(["c", "a", "top", "b"]);
  });

  it("groups cards into a new column, top to bottom", () => {
    const res = groupIntoColumn(
      [card("low", 0, 200), card("high", 50, 0)],
      new Set(["low", "high"]),
      "Col",
    )!;
    const items = layoutItems(res.items);
    const index = indexItems(items);
    expect(index.children.get(res.key)!.map((i) => i.key)).toEqual([
      "high",
      "low",
    ]);
  });
});

describe("item operations", () => {
  it("deletes columns with their cards and detaches lines", () => {
    const items = [
      column("c"),
      card("a", 0, 0, { parentItemId: "c" }),
      card("b", 300, 0),
      line("l", "a", "b"),
      line("gone", "a", "c"),
    ];
    const left = deleteItems(items, ["c"]);
    expect(left.map((i) => i.key)).toEqual(["b", "l"]);
    expect((left[1]!.data as { from: unknown }).from).toEqual({
      point: { x: 50, y: 25 },
    });
  });

  it("copies lines between copied cards and re-keys references", () => {
    const items = [
      column("c"),
      card("a", 0, 0, { parentItemId: "c" }),
      card("b", 300, 0),
      line("l", "a", "b"),
      line("l2", "a", "x"),
    ];
    const clip = copyItems(items, ["c", "b"]);
    expect(clip.items.map((i) => i.key)).toEqual(["c", "a", "b", "l"]);
    const { items: copies, keyMap } = cloneClip(clip, 10, 20);
    expect(copies.every((i) => !["c", "a", "b", "l"].includes(i.key))).toBe(
      true,
    );
    expect(copies[1]!.parentItemId).toBe(keyMap.get("c"));
    expect(copies[3]!.data).toMatchObject({
      from: { itemId: keyMap.get("a") },
      to: { itemId: keyMap.get("b") },
    });
    expect(copies[2]).toMatchObject({ x: 310, y: 20 });
  });

  it("moves selected cards, not locked ones; free line ends move along", () => {
    const items = [
      card("a"),
      card("locked", 0, 0, { style: { locked: true } }),
      card("l", 0, 0, {
        kind: "connector",
        data: { from: { point: { x: 1, y: 1 } }, to: { itemId: "a" } },
      }),
    ];
    const origin = new Map(items.map((i) => [i.key, i]));
    const moved = moveItems(items, origin, 5, 5);
    expect(moved[0]).toMatchObject({ x: 5, y: 5 });
    expect(moved[1]).toMatchObject({ x: 0, y: 0 });
    expect(moved[2]!.data).toMatchObject({
      from: { point: { x: 6, y: 6 } },
      to: { itemId: "a" },
    });
  });

  it("changes layers of top-level items", () => {
    const items = [card("a"), card("b"), card("c"), card("d")];
    const keys = (xs: CanvasItem[]) => xs.map((i) => i.key).join("");
    expect(keys(moveLayer(items, new Set(["a"]), "front"))).toBe("bcda");
    expect(keys(moveLayer(items, new Set(["d"]), "back"))).toBe("dabc");
    expect(keys(moveLayer(items, new Set(["b"]), "forward"))).toBe("acbd");
    expect(keys(moveLayer(items, new Set(["c"]), "backward"))).toBe("acbd");
    expect(keys(moveLayer(items, new Set(["d"]), "forward"))).toBe("abcd");
  });
});

describe("history", () => {
  it("undoes and redoes, coalescing tagged edits", () => {
    const h = createCanvasHistory();
    const s0 = [card("a")];
    const s1 = [card("a", 10)];
    const s2 = [card("a", 20)];
    h.record(s0, "typing");
    h.record(s1, "typing");
    expect(h.undo(s2)).toBe(s0);
    expect(h.redo(s0)).toBe(s2);
    h.record(s2);
    expect(h.canRedo()).toBe(false);
    expect(h.undo([])).toBe(s2);
    expect(h.undo(s2)).toBe(s0);
    expect(h.undo(s0)).toBeNull();
  });
});
