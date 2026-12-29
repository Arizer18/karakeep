// Pure edits of the item list (array order = stacking order).

import type { CanvasItem, ConnectorData, ConnectorEnd } from "./canvasTypes";
import { connectorData, itemStyle, mapItemRefs } from "./canvasTypes";
import { anchorPoint, centreOf, itemBox } from "./canvasGeometry";
import { canJoinColumn, COLUMN_PAD, indexItems } from "./canvasLayout";

let keyCounter = 0;
export const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `local-${Date.now()}-${keyCounter++}`;

export const isLocked = (item: CanvasItem) => !!itemStyle(item).locked;

/** Keys plus the cards of selected columns. */
export function withColumnCards(items: CanvasItem[], keys: Iterable<string>) {
  const set = new Set(keys);
  for (const item of items) {
    if (
      item.parentItemId &&
      set.has(item.parentItemId) &&
      canJoinColumn(item)
    ) {
      set.add(item.key);
    }
  }
  return set;
}

/** Points line ends attached to `gone` cards at where those cards were. */
function detachEnds(
  line: CanvasItem,
  gone: Map<string, CanvasItem>,
): CanvasItem {
  const d = connectorData(line);
  const end = (e: ConnectorEnd): ConnectorEnd => {
    const card = e.itemId ? gone.get(e.itemId) : undefined;
    if (!card) return e;
    const box = itemBox(card);
    return { point: e.anchor ? anchorPoint(box, e.anchor) : centreOf(box) };
  };
  const from = end(d.from);
  const to = end(d.to);
  if (from === d.from && to === d.to) return line;
  return { ...line, data: { ...line.data, from, to } };
}

/**
 * Removes items, with the cards of removed columns. Lines lose the ends of
 * removed cards (left where the card was); lines with no card left are
 * removed too.
 */
export function deleteItems(items: CanvasItem[], keys: Iterable<string>) {
  const removed = withColumnCards(items, keys);
  const gone = new Map(
    items.filter((i) => removed.has(i.key)).map((i) => [i.key, i]),
  );
  return items.flatMap((item) => {
    if (removed.has(item.key)) return [];
    if (item.kind !== "connector") return [item];
    const d = connectorData(item);
    const ends = [d.from.itemId, d.to.itemId].filter(Boolean) as string[];
    if (ends.length && ends.every((k) => gone.has(k))) return [];
    return [detachEnds(item, gone)];
  });
}

export interface CanvasClip {
  items: CanvasItem[];
}

/**
 * What copying `keys` takes: the items, their columns' cards, and lines whose
 * attached ends are all copied. Copied lines attached to cards that aren't
 * copied are detached where those cards are.
 */
export function copyItems(
  items: CanvasItem[],
  keys: Iterable<string>,
): CanvasClip {
  const set = withColumnCards(items, keys);
  for (const item of items) {
    if (item.kind !== "connector") continue;
    const d = connectorData(item);
    const ends = [d.from.itemId, d.to.itemId].filter(Boolean) as string[];
    if (ends.length && ends.every((k) => set.has(k))) set.add(item.key);
  }
  const outside = new Map(
    items.filter((i) => !set.has(i.key)).map((i) => [i.key, i]),
  );
  return {
    items: items
      .filter((i) => set.has(i.key))
      .map((i) => (i.kind === "connector" ? detachEnds(i, outside) : i)),
  };
}

/**
 * Copies of the clip's items with new keys, moved by (dx, dy), references
 * pointing at the copies.
 */
export function cloneClip(clip: CanvasClip, dx: number, dy: number) {
  const keyMap = new Map(clip.items.map((i) => [i.key, newKey()]));
  const shift = (e: ConnectorEnd): ConnectorEnd =>
    e.point && !e.itemId
      ? { ...e, point: { x: e.point.x + dx, y: e.point.y + dy } }
      : e;
  const items = clip.items.map((item) => {
    let copy: CanvasItem = {
      ...item,
      key: keyMap.get(item.key)!,
      x: item.x + dx,
      y: item.y + dy,
      parentItemId:
        item.parentItemId && keyMap.has(item.parentItemId)
          ? item.parentItemId
          : null,
    };
    if (item.kind === "connector") {
      const d = connectorData(item);
      const data: ConnectorData = {
        ...d,
        from: shift(d.from),
        to: shift(d.to),
        curve: d.curve ? { x: d.curve.x + dx, y: d.curve.y + dy } : d.curve,
      };
      copy = { ...copy, data: data as unknown as Record<string, unknown> };
    }
    return mapItemRefs(copy, (k) => keyMap.get(k));
  });
  return { items, keyMap };
}

/** Top-level items among `keys` (column cards stack with their column). */
const topLevel = (items: CanvasItem[], keys: ReadonlySet<string>) => {
  const index = indexItems(items);
  return new Set(
    [...keys].filter((k) => {
      const item = index.byKey.get(k);
      if (!item) return false;
      const parent = item.parentItemId
        ? index.byKey.get(item.parentItemId)
        : undefined;
      return !(parent?.kind === "column" && canJoinColumn(item));
    }),
  );
};

export type LayerMove = "front" | "back" | "forward" | "backward";

export function moveLayer(
  items: CanvasItem[],
  keys: ReadonlySet<string>,
  move: LayerMove,
) {
  const sel = topLevel(items, keys);
  if (!sel.size) return items;
  if (move === "front" || move === "back") {
    const picked = items.filter((i) => sel.has(i.key));
    const rest = items.filter((i) => !sel.has(i.key));
    return move === "front" ? [...rest, ...picked] : [...picked, ...rest];
  }
  // One step past the nearest unselected top-level neighbour.
  const isTop = topLevel(items, new Set(items.map((i) => i.key)));
  const out = [...items];
  const order =
    move === "forward" ? [...out.keys()].reverse() : [...out.keys()];
  for (const i of order) {
    const item = out[i]!;
    if (!sel.has(item.key)) continue;
    const dir = move === "forward" ? 1 : -1;
    let j = i + dir;
    while (j >= 0 && j < out.length && !isTop.has(out[j]!.key)) j += dir;
    if (j < 0 || j >= out.length || sel.has(out[j]!.key)) continue;
    out.splice(i, 1);
    out.splice(j, 0, item);
  }
  return out;
}

/**
 * Moves the given items from their `origin` positions by (dx, dy): cards
 * (unless locked), and free line ends and curves. Cards in columns move
 * with their column.
 */
export function moveItems(
  items: CanvasItem[],
  origin: ReadonlyMap<string, CanvasItem>,
  dx: number,
  dy: number,
) {
  return items.map((item) => {
    const from = origin.get(item.key);
    if (!from || isLocked(from)) return item;
    if (item.kind === "connector") {
      const d = connectorData(from);
      const shift = (e: ConnectorEnd): ConnectorEnd =>
        e.point && !e.itemId
          ? { ...e, point: { x: e.point.x + dx, y: e.point.y + dy } }
          : e;
      return {
        ...item,
        data: {
          ...item.data,
          from: shift(d.from),
          to: shift(d.to),
          curve: d.curve ? { x: d.curve.x + dx, y: d.curve.y + dy } : d.curve,
        },
      };
    }
    return { ...item, x: from.x + dx, y: from.y + dy };
  });
}

/** Puts `keys` (in their current order) into `column` at `index`. */
export function moveIntoColumn(
  items: CanvasItem[],
  keys: ReadonlySet<string>,
  columnKey: string,
  index: number,
) {
  const moving = items
    .filter((i) => keys.has(i.key) && canJoinColumn(i) && i.key !== columnKey)
    .map((i) => ({ ...i, parentItemId: columnKey }));
  if (!moving.length) return items;
  const movingKeys = new Set(moving.map((i) => i.key));
  const rest = items.filter((i) => !movingKeys.has(i.key));
  const siblings = rest.filter((i) => i.parentItemId === columnKey);
  let at: number;
  if (index < siblings.length) {
    at = rest.indexOf(siblings[index]!);
  } else if (siblings.length) {
    at = rest.indexOf(siblings[siblings.length - 1]!) + 1;
  } else {
    at = rest.length;
  }
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

/** Takes cards out of their column. */
export function releaseFromColumns(
  items: CanvasItem[],
  keys: ReadonlySet<string>,
) {
  return items.map((i) =>
    keys.has(i.key) && i.parentItemId ? { ...i, parentItemId: null } : i,
  );
}

/** A new column holding the selected cards, ordered top to bottom. */
export function groupIntoColumn(
  items: CanvasItem[],
  keys: ReadonlySet<string>,
  title: string,
) {
  const cards = items
    .filter(
      (i) =>
        keys.has(i.key) && canJoinColumn(i) && !i.parentItemId && !isLocked(i),
    )
    .sort((a, b) => a.y - b.y || a.x - b.x);
  if (!cards.length) return null;
  const key = newKey();
  const column: CanvasItem = {
    key,
    bookmarkId: null,
    kind: "column",
    x: Math.min(...cards.map((c) => c.x)) - COLUMN_PAD,
    y: Math.min(...cards.map((c) => c.y)) - 50,
    width: Math.max(
      260,
      Math.max(...cards.map((c) => c.width)) + COLUMN_PAD * 2,
    ),
    height: 120,
    content: title,
    parentItemId: null,
    style: {},
    data: {},
  };
  const cardKeys = new Set(cards.map((c) => c.key));
  const first = items.findIndex((i) => cardKeys.has(i.key));
  const rest = items.filter((i) => !cardKeys.has(i.key));
  const at = Math.min(first, rest.length);
  return {
    key,
    items: [
      ...rest.slice(0, at),
      column,
      ...cards.map((c) => ({ ...c, parentItemId: key })),
      ...rest.slice(at),
    ],
  };
}

/** Plain text for the system clipboard. */
export function clipText(
  items: CanvasItem[],
  urlOf: (bookmarkId: string) => string | null | undefined,
) {
  return items
    .flatMap((i) => {
      if (i.kind === "bookmark" && i.bookmarkId) {
        return urlOf(i.bookmarkId) ?? [];
      }
      if (i.kind === "connector") return [];
      return i.content.trim() ? [i.content.trim()] : [];
    })
    .join("\n\n");
}
