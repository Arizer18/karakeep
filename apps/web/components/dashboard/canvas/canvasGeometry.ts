// Pure geometry for the canvas: world/screen coordinates, boxes, line ends.

import type {
  Box,
  CanvasItem,
  ConnectorData,
  ConnectorEnd,
  Point,
} from "./canvasTypes";
import { connectorData } from "./canvasTypes";

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
export const clampZoom = (z: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export interface View {
  x: number;
  y: number;
  zoom: number;
}

/** A point on the surface (relative to its top left) in world coordinates. */
export const toWorld = (view: View, sx: number, sy: number): Point => ({
  x: (sx - view.x) / view.zoom,
  y: (sy - view.y) / view.zoom,
});

export const centreOf = (b: Box): Point => ({
  x: b.x + b.width / 2,
  y: b.y + b.height / 2,
});

export function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

export const containsPoint = (b: Box, p: Point) =>
  p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;

/** The normalized box spanned by two corners. */
export function boxFrom(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export function boundsOf(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Where the ray from the box's centre towards `toward` leaves the box. */
export function edgePoint(box: Box, toward: Point): Point {
  const c = centreOf(box);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const sx = dx === 0 ? Infinity : box.width / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : box.height / 2 / Math.abs(dy);
  const s = Math.min(sx, sy, 1);
  return { x: c.x + dx * s, y: c.y + dy * s };
}

export const anchorPoint = (box: Box, anchor: Point): Point => ({
  x: box.x + anchor.x * box.width,
  y: box.y + anchor.y * box.height,
});

/** The anchor (0..1 relative point) of `p` on `box`, clamped to the box. */
export const anchorOf = (box: Box, p: Point): Point => ({
  x: box.width ? Math.min(1, Math.max(0, (p.x - box.x) / box.width)) : 0.5,
  y: box.height ? Math.min(1, Math.max(0, (p.y - box.y) / box.height)) : 0.5,
});

export interface ConnectorGeometry {
  a: Point;
  b: Point;
  /** The quadratic control point, for curved lines. */
  control: Point | null;
  /** The point halfway along the line (the curve handle). */
  mid: Point;
}

/**
 * Where a line's ends are. `boxOf` gives the box a card end attaches to (a
 * card hidden in a collapsed column gives the column's box), or undefined for
 * cards that are gone.
 */
export function connectorGeometry(
  data: ConnectorData,
  boxOf: (key: string) => Box | undefined,
): ConnectorGeometry {
  const fixed = (end: ConnectorEnd): Point | null => {
    if (end.itemId) {
      const box = boxOf(end.itemId);
      if (box) return end.anchor ? anchorPoint(box, end.anchor) : null;
    }
    return end.point ?? null;
  };
  const reference = (end: ConnectorEnd): Point => {
    const box = end.itemId ? boxOf(end.itemId) : undefined;
    if (box) return end.anchor ? anchorPoint(box, end.anchor) : centreOf(box);
    return end.point ?? { x: 0, y: 0 };
  };
  const curve = data.curve ?? null;
  const resolve = (end: ConnectorEnd, other: ConnectorEnd): Point => {
    const p = fixed(end);
    if (p) return p;
    const box = boxOf(end.itemId!);
    if (!box) return end.point ?? reference(other);
    return edgePoint(box, curve ?? reference(other));
  };
  const a = resolve(data.from, data.to);
  const b = resolve(data.to, data.from);
  if (!curve) {
    return {
      a,
      b,
      control: null,
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  }
  // The curve passes through `curve` halfway along.
  const control = {
    x: 2 * curve.x - (a.x + b.x) / 2,
    y: 2 * curve.y - (a.y + b.y) / 2,
  };
  return { a, b, control, mid: curve };
}

export function connectorPath(g: ConnectorGeometry) {
  return g.control
    ? `M ${g.a.x} ${g.a.y} Q ${g.control.x} ${g.control.y} ${g.b.x} ${g.b.y}`
    : `M ${g.a.x} ${g.a.y} L ${g.b.x} ${g.b.y}`;
}

/** An arrowhead at `tip`, pointing away from `from`. */
export function arrowHead(tip: Point, from: Point, size: number) {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const spread = Math.PI / 7;
  const p = (a: number) =>
    `${tip.x - size * Math.cos(a)},${tip.y - size * Math.sin(a)}`;
  return `${tip.x},${tip.y} ${p(angle - spread)} ${p(angle + spread)}`;
}

export function connectorBox(g: ConnectorGeometry): Box {
  const pts = [g.a, g.b, ...(g.control ? [g.mid] : [])];
  return boundsOf(pts.map((p) => ({ ...p, width: 0, height: 0 })))!;
}

/** Distance from `p` to the segment a–b. */
export function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len
    ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len))
    : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * A spot for a `w`×`h` card near `centre` that doesn't overlap `boxes`,
 * searched in rings around the centre; the centre itself if none is free.
 */
export function findFreeSpot(
  boxes: Box[],
  centre: Point,
  w: number,
  h: number,
): Point {
  const gap = 16;
  const fits = (x: number, y: number) =>
    !boxes.some((b) =>
      intersects(
        { x: x - gap, y: y - gap, width: w + gap * 2, height: h + gap * 2 },
        b,
      ),
    );
  const start = { x: centre.x - w / 2, y: centre.y - h / 2 };
  if (fits(start.x, start.y)) return start;
  const step = 40;
  for (let ring = 1; ring <= 25; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (const [dx, dy] of [
        [i, -ring],
        [i, ring],
        [-ring, i],
        [ring, i],
      ] as const) {
        const x = start.x + dx * step;
        const y = start.y + dy * step;
        if (fits(x, y)) return { x, y };
      }
    }
  }
  return start;
}

export const itemBox = (i: CanvasItem): Box => ({
  x: i.x,
  y: i.y,
  width: i.width,
  height: i.height,
});

export { connectorData };
