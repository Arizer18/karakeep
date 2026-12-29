import type { SketchData, SketchPoint, SketchStroke } from "../types";

// Stroke data is stored with the board, so it's kept compact: whole-number
// coordinates, pressure to two decimals, points closer than a pixel or two
// dropped, and each finished stroke simplified.

export const PEN_SIZES = [1, 2, 3, 4] as const;
const PEN_WIDTHS: Record<number, number> = { 1: 2, 2: 4, 3: 8, 4: 14 };

export const SKETCH_COLORS = [
  "ink",
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
] as const;
export type SketchColor = (typeof SKETCH_COLORS)[number];

// Mid-tone inks that read on light and dark cards; "ink" follows the text
// colour.
const COLOR_VALUES: Record<SketchColor, string> = {
  ink: "currentColor",
  red: "#e5484d",
  orange: "#f76b15",
  yellow: "#e2a336",
  green: "#30a46c",
  blue: "#3e7bfa",
  purple: "#8e4ec6",
};

export function sketchColorValue(color: string) {
  return COLOR_VALUES[color as SketchColor] ?? COLOR_VALUES.ink;
}

export const MAX_POINTS_PER_STROKE = 500;
export const MAX_STROKES = 1000;
export const MAX_TOTAL_POINTS = 40000;
const MIN_POINT_DISTANCE = 1.5;
const SIMPLIFY_TOLERANCE = 0.75;

export function penWidth(size: number) {
  return PEN_WIDTHS[size] ?? PEN_WIDTHS[2];
}

export function roundPoint(
  x: number,
  y: number,
  pressure: number,
): SketchPoint {
  const p = Number.isFinite(pressure) && pressure > 0 ? pressure : 0.5;
  return [Math.round(x), Math.round(y), Math.round(Math.min(1, p) * 100) / 100];
}

/** Appends a point unless it's too close to the last one. */
export function appendPoint(points: SketchPoint[], point: SketchPoint) {
  const last = points[points.length - 1];
  if (
    last &&
    Math.hypot(point[0] - last[0], point[1] - last[1]) < MIN_POINT_DISTANCE
  ) {
    return false;
  }
  points.push(point);
  return true;
}

function distanceToSegment(
  p: readonly number[],
  a: readonly number[],
  b: readonly number[],
) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq),
        );
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// Ramer-Douglas-Peucker. Pressure changes keep a point too, so variable
// width strokes keep their shape.
function simplify(points: SketchPoint[], tolerance: number): SketchPoint[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop()!;
    let maxDistance = 0;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const d =
        distanceToSegment(points[i], points[start], points[end]) +
        Math.abs(points[i][2] - points[start][2]) * 4;
      if (d > maxDistance) {
        maxDistance = d;
        index = i;
      }
    }
    if (index !== -1 && maxDistance > tolerance) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** A finished stroke, simplified and capped to MAX_POINTS_PER_STROKE. */
export function finishStroke(stroke: SketchStroke): SketchStroke {
  let points = simplify(stroke.points, SIMPLIFY_TOLERANCE);
  let tolerance = SIMPLIFY_TOLERANCE;
  while (points.length > MAX_POINTS_PER_STROKE && tolerance < 64) {
    tolerance *= 2;
    points = simplify(stroke.points, tolerance);
  }
  if (points.length > MAX_POINTS_PER_STROKE) {
    const step = points.length / MAX_POINTS_PER_STROKE;
    points = Array.from(
      { length: MAX_POINTS_PER_STROKE },
      (_, i) => points[Math.min(points.length - 1, Math.round(i * step))],
    );
    points[points.length - 1] = stroke.points[stroke.points.length - 1];
  }
  return { ...stroke, points };
}

export function totalPoints(strokes: SketchStroke[]) {
  return strokes.reduce((n, s) => n + s.points.length, 0);
}

/** Whether another stroke of `points` points fits. */
export function canAddStroke(strokes: SketchStroke[], points: number) {
  return (
    strokes.length < MAX_STROKES &&
    totalPoints(strokes) + points <= MAX_TOTAL_POINTS
  );
}

/** Strokes the eraser at (x, y) with `radius` doesn't touch. */
export function eraseAt(
  strokes: SketchStroke[],
  x: number,
  y: number,
  radius: number,
) {
  const p = [x, y];
  return strokes.filter((stroke) => {
    const reach = radius + penWidth(stroke.size) / 2;
    const pts = stroke.points;
    if (pts.length === 1)
      return Math.hypot(pts[0][0] - x, pts[0][1] - y) > reach;
    for (let i = 1; i < pts.length; i++) {
      if (distanceToSegment(p, pts[i - 1], pts[i]) <= reach) return false;
    }
    return true;
  });
}

export interface StrokePath {
  d: string;
  width: number;
}

function smoothPath(points: SketchPoint[]) {
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M${x} ${y}l0.01 0`;
  }
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    d += `Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const last = points[points.length - 1];
  return `${d}L${last[0]} ${last[1]}`;
}

/**
 * SVG paths for a stroke. Pressure sets the width: runs of points with about
 * the same width share one smoothed path.
 */
export function strokeToPaths(stroke: SketchStroke): StrokePath[] {
  const base = penWidth(stroke.size);
  const widthAt = (p: number) =>
    Math.max(0.5, Math.round(base * (0.4 + p * 1.2) * 2) / 2);
  const pts = stroke.points;
  if (pts.length === 0) return [];
  const paths: StrokePath[] = [];
  let run: SketchPoint[] = [pts[0]];
  let width = widthAt(pts[0][2]);
  for (let i = 1; i < pts.length; i++) {
    const w = widthAt(pts[i][2]);
    run.push(pts[i]);
    if (w !== width && i < pts.length - 1) {
      paths.push({ d: smoothPath(run), width });
      run = [pts[i]];
      width = w;
    }
  }
  paths.push({ d: smoothPath(run), width });
  return paths;
}

/** Data from storage, made safe to render. */
export function normaliseSketch(
  data: Partial<SketchData> | undefined,
): SketchData {
  const strokes = Array.isArray(data?.strokes) ? data.strokes : [];
  return {
    strokes: strokes
      .filter(
        (s): s is SketchStroke =>
          !!s && Array.isArray(s.points) && s.points.length > 0,
      )
      .map((s) => ({
        color: typeof s.color === "string" ? s.color : "ink",
        size: PEN_WIDTHS[s.size] ? s.size : 2,
        points: s.points
          .filter(
            (p): p is SketchPoint =>
              Array.isArray(p) &&
              Number.isFinite(p[0]) &&
              Number.isFinite(p[1]),
          )
          .map((p) => [p[0], p[1], Number.isFinite(p[2]) ? p[2] : 0.5]),
      })),
    ...(Number.isFinite(data?.width) && Number.isFinite(data?.height)
      ? { width: data!.width, height: data!.height }
      : {}),
  };
}
