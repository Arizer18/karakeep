// The canvas item model shared by the workspace, the save queue and the card
// bodies. Mirrors `visualCanvasItems` (see packages/db/schema.ts).

export const CANVAS_ITEM_KINDS = [
  "bookmark",
  "note",
  "column",
  "board",
  "connector",
  "todo",
  "table",
  "sketch",
] as const;

export type CanvasItemKind = (typeof CANVAS_ITEM_KINDS)[number];

export interface CardStyle {
  color?: string;
  locked?: boolean;
  collapsed?: boolean;
  rotation?: number;
  hide?: {
    image?: boolean;
    title?: boolean;
    url?: boolean;
    description?: boolean;
    source?: boolean;
  };
  caption?: string;
  /** The user set the height by hand; auto-height cards only grow. */
  fixedHeight?: boolean;
  [key: string]: unknown;
}

export interface Point {
  x: number;
  y: number;
}

/** A line end: attached to a card (at `anchor`, or the nearest edge) or free. */
export interface ConnectorEnd {
  itemId?: string;
  anchor?: Point;
  point?: Point;
}

export interface ConnectorData {
  from: ConnectorEnd;
  to: ConnectorEnd;
  curve?: Point | null;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  label?: string;
  color?: string;
  weight?: number;
}

export interface BoardData {
  canvasId: string;
}

export type CanvasItemData = Record<string, unknown>;

export interface CanvasItem {
  // Client-side identity for React and interactions: the server id for
  // loaded items, a client id for items added here (the save queue maps it to
  // the server id once saved). References between items (parentItemId, line
  // ends) use keys too.
  key: string;
  bookmarkId: string | null;
  kind: CanvasItemKind;
  x: number;
  y: number;
  width: number;
  height: number;
  content: string;
  // Always set for loaded and new items; optional so older drafts load.
  parentItemId?: string | null;
  style?: CardStyle;
  data?: CanvasItemData;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const itemStyle = (item: CanvasItem): CardStyle => item.style ?? {};

export function connectorData(item: CanvasItem): ConnectorData {
  const d = (item.data ?? {}) as Partial<ConnectorData>;
  return {
    ...d,
    from: d.from ?? { point: { x: item.x, y: item.y } },
    to: d.to ?? {
      point: { x: item.x + item.width, y: item.y + item.height },
    },
  };
}

export function boardCanvasId(item: CanvasItem): string | null {
  const id = (item.data as Partial<BoardData> | undefined)?.canvasId;
  return item.kind === "board" && typeof id === "string" ? id : null;
}

/** Item references (by key) this item holds. */
export function itemRefs(item: CanvasItem): string[] {
  const refs: string[] = [];
  if (item.parentItemId) refs.push(item.parentItemId);
  if (item.kind === "connector") {
    const d = connectorData(item);
    if (d.from.itemId) refs.push(d.from.itemId);
    if (d.to.itemId) refs.push(d.to.itemId);
  }
  return refs;
}

/** The item with its references renamed by `rename` (unknown: left as is). */
export function mapItemRefs(
  item: CanvasItem,
  rename: (key: string) => string | undefined,
): CanvasItem {
  const parentItemId = item.parentItemId
    ? (rename(item.parentItemId) ?? item.parentItemId)
    : item.parentItemId;
  if (item.kind !== "connector" || !item.data) {
    return parentItemId === item.parentItemId
      ? item
      : { ...item, parentItemId };
  }
  const d = item.data as Partial<ConnectorData>;
  const end = (e: ConnectorEnd | undefined) =>
    e?.itemId ? { ...e, itemId: rename(e.itemId) ?? e.itemId } : e;
  return {
    ...item,
    parentItemId,
    data: { ...item.data, from: end(d.from), to: end(d.to) },
  };
}
