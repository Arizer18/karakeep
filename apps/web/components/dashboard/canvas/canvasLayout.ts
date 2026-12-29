// Derived layout: cards in columns are stacked in their column (in array
// order), columns grow with their cards, and a line's box follows its ends.
// The derived positions are saved too, so other clients show them in place.

import type { Box, CanvasItem } from "./canvasTypes";
import { connectorData, itemStyle } from "./canvasTypes";
import {
  connectorBox,
  connectorGeometry,
  containsPoint,
  itemBox,
} from "./canvasGeometry";

export const COLUMN_HEADER = 44;
export const COLUMN_PAD = 10;
export const COLUMN_GAP = 10;
export const COLUMN_MIN_HEIGHT = 120;

export const canJoinColumn = (item: CanvasItem) =>
  item.kind !== "column" && item.kind !== "connector";

export const isCollapsed = (item: CanvasItem) =>
  item.kind === "column" && !!itemStyle(item).collapsed;

export interface CanvasIndex {
  byKey: Map<string, CanvasItem>;
  /** Cards of each column, in order. */
  children: Map<string, CanvasItem[]>;
}

export function indexItems(items: CanvasItem[]): CanvasIndex {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const children = new Map<string, CanvasItem[]>();
  for (const item of items) {
    const parent = item.parentItemId ? byKey.get(item.parentItemId) : undefined;
    if (parent?.kind === "column" && canJoinColumn(item)) {
      const list = children.get(parent.key) ?? [];
      list.push(item);
      children.set(parent.key, list);
    }
  }
  return { byKey, children };
}

/** The column a card is in, if it really is in one. */
export function columnOf(index: CanvasIndex, item: CanvasItem) {
  const parent = item.parentItemId
    ? index.byKey.get(item.parentItemId)
    : undefined;
  return parent?.kind === "column" && canJoinColumn(item) ? parent : undefined;
}

/** Hidden in a collapsed column. */
export const isHidden = (index: CanvasIndex, item: CanvasItem) => {
  const col = columnOf(index, item);
  return !!col && isCollapsed(col);
};

/**
 * The box a line end attaches to: the card's, or its column's while the
 * column is collapsed.
 */
export function attachBox(index: CanvasIndex, key: string): Box | undefined {
  const item = index.byKey.get(key);
  if (!item || item.kind === "connector") return undefined;
  const col = columnOf(index, item);
  return col && isCollapsed(col) ? itemBox(col) : itemBox(item);
}

const sameBox = (a: CanvasItem, b: Box) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * Applies the derived layout. Items in `floating` (being dragged) keep their
 * own position and don't take space in their column. Unchanged items keep
 * their identity; the array itself is new only if something changed.
 */
export function layoutItems(
  items: CanvasItem[],
  floating: ReadonlySet<string> = new Set(),
): CanvasItem[] {
  const index = indexItems(items);
  const next = new Map<string, Box>();
  for (const item of items) {
    if (item.kind !== "column") continue;
    let cursor = item.y + COLUMN_HEADER;
    const kids = (index.children.get(item.key) ?? []).filter(
      (k) => !floating.has(k.key),
    );
    for (const kid of kids) {
      next.set(kid.key, {
        x: item.x + COLUMN_PAD,
        y: cursor,
        width: Math.max(20, item.width - COLUMN_PAD * 2),
        height: kid.height,
      });
      cursor += kid.height + COLUMN_GAP;
    }
    const height = isCollapsed(item)
      ? COLUMN_HEADER
      : Math.max(
          COLUMN_MIN_HEIGHT,
          cursor - item.y + (kids.length ? COLUMN_PAD - COLUMN_GAP : 0),
        );
    next.set(item.key, { ...itemBox(item), height });
  }
  const boxOf = (key: string) => {
    const item = index.byKey.get(key);
    if (!item || item.kind === "connector") return undefined;
    const col = columnOf(index, item);
    if (col && isCollapsed(col)) return next.get(col.key) ?? itemBox(col);
    return next.get(key) ?? itemBox(item);
  };
  for (const item of items) {
    if (item.kind !== "connector") continue;
    next.set(
      item.key,
      connectorBox(connectorGeometry(connectorData(item), boxOf)),
    );
  }
  let changed = false;
  const out = items.map((item) => {
    let result = item;
    // A reference to something that isn't a column is dropped.
    if (item.parentItemId && !columnOf(index, item)) {
      result = { ...result, parentItemId: null };
    }
    const box = next.get(item.key);
    if (box && !sameBox(result, box)) result = { ...result, ...box };
    if (result !== item) changed = true;
    return result;
  });
  return changed ? out : items;
}

/**
 * Cards in drawing order: the array order, with each column's cards right
 * after their column. Lines are drawn separately.
 */
export function renderOrder(items: CanvasItem[], index: CanvasIndex) {
  const out: CanvasItem[] = [];
  for (const item of items) {
    if (item.kind === "connector" || columnOf(index, item)) continue;
    out.push(item);
    if (item.kind === "column" && !isCollapsed(item)) {
      out.push(...(index.children.get(item.key) ?? []));
    }
  }
  return out;
}

/** The topmost column under `p`, other than `exclude`d ones. */
export function columnAt(
  items: CanvasItem[],
  p: { x: number; y: number },
  exclude: ReadonlySet<string>,
) {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (
      item.kind === "column" &&
      !exclude.has(item.key) &&
      !isCollapsed(item) &&
      containsPoint(itemBox(item), p)
    ) {
      return item;
    }
  }
  return undefined;
}

/**
 * Where cards dropped at height `y` go in `column`: the index among its
 * other cards, and the height of the drop line (world coordinates).
 */
export function columnDropSlot(
  index: CanvasIndex,
  column: CanvasItem,
  y: number,
  exclude: ReadonlySet<string>,
) {
  const kids = (index.children.get(column.key) ?? []).filter(
    (k) => !exclude.has(k.key),
  );
  let cursor = column.y + COLUMN_HEADER;
  for (let i = 0; i < kids.length; i++) {
    const h = kids[i]!.height;
    if (y < cursor + h / 2) {
      return { index: i, lineY: cursor - COLUMN_GAP / 2 };
    }
    cursor += h + COLUMN_GAP;
  }
  return { index: kids.length, lineY: cursor - COLUMN_GAP / 2 };
}
