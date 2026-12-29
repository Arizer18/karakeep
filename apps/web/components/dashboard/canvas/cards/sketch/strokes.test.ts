import { describe, expect, it } from "vitest";

import type { SketchPoint, SketchStroke } from "../types";
import {
  appendPoint,
  canAddStroke,
  eraseAt,
  finishStroke,
  MAX_POINTS_PER_STROKE,
  MAX_STROKES,
  normaliseSketch,
  roundPoint,
  strokeToPaths,
} from "./strokes";

describe("sketch stroke encoding", () => {
  it("rounds coordinates and pressure", () => {
    expect(roundPoint(10.4, 20.6, 0.3333)).toEqual([10, 21, 0.33]);
    // Mouse (0 or missing pressure) counts as a normal press.
    expect(roundPoint(1, 2, 0)).toEqual([1, 2, 0.5]);
    expect(roundPoint(1, 2, NaN)[2]).toBe(0.5);
    expect(roundPoint(1, 2, 3)[2]).toBe(1);
  });

  it("drops points too close to the previous one", () => {
    const points: SketchPoint[] = [];
    expect(appendPoint(points, [0, 0, 0.5])).toBe(true);
    expect(appendPoint(points, [1, 0, 0.5])).toBe(false);
    expect(appendPoint(points, [3, 0, 0.5])).toBe(true);
    expect(points).toHaveLength(2);
  });

  it("simplifies straight runs to their ends", () => {
    const points = Array.from({ length: 100 }, (_, i): SketchPoint => [
      i * 2,
      i * 2,
      0.5,
    ]);
    const done = finishStroke({ points, color: "ink", size: 2 });
    expect(done.points).toEqual([points[0], points[99]]);
  });

  it("keeps corners", () => {
    const points: SketchPoint[] = [
      ...Array.from({ length: 20 }, (_, i): SketchPoint => [i * 5, 0, 0.5]),
      ...Array.from({ length: 20 }, (_, i): SketchPoint => [95, i * 5, 0.5]),
    ];
    const done = finishStroke({ points, color: "ink", size: 2 });
    expect(done.points.length).toBeLessThanOrEqual(4);
    expect(done.points).toContainEqual([95, 0, 0.5]);
  });

  it("caps the points of a long scribble", () => {
    const points = Array.from({ length: 5000 }, (_, i): SketchPoint => [
      Math.round(Math.cos(i / 3) * (100 + i / 10)),
      Math.round(Math.sin(i / 3) * (100 + i / 10)),
      0.5,
    ]);
    const done = finishStroke({ points, color: "ink", size: 2 });
    expect(done.points.length).toBeLessThanOrEqual(MAX_POINTS_PER_STROKE);
    expect(done.points[0]).toEqual(points[0]);
    expect(done.points.at(-1)).toEqual(points.at(-1));
  });

  it("stays compact as JSON", () => {
    const points = Array.from({ length: 300 }, (_, i): SketchPoint =>
      roundPoint(i * 1.37, Math.sin(i / 10) * 50, 0.5),
    );
    const done = finishStroke({ points, color: "ink", size: 2 });
    expect(JSON.stringify(done).length).toBeLessThan(3000);
  });

  it("limits the number of strokes", () => {
    const stroke: SketchStroke = {
      points: [[0, 0, 0.5]],
      color: "ink",
      size: 1,
    };
    expect(canAddStroke([], 10)).toBe(true);
    expect(canAddStroke(Array(MAX_STROKES).fill(stroke), 1)).toBe(false);
  });

  it("erases only the strokes it touches", () => {
    const a: SketchStroke = {
      points: [
        [0, 0, 0.5],
        [100, 0, 0.5],
      ],
      color: "ink",
      size: 1,
    };
    const b: SketchStroke = {
      points: [
        [0, 50, 0.5],
        [100, 50, 0.5],
      ],
      color: "red",
      size: 1,
    };
    expect(eraseAt([a, b], 50, 2, 3)).toEqual([b]);
    expect(eraseAt([a, b], 50, 25, 3)).toEqual([a, b]);
  });

  it("splits a pressure stroke into width runs", () => {
    const even = strokeToPaths({
      points: [
        [0, 0, 0.5],
        [10, 0, 0.5],
        [20, 0, 0.5],
      ],
      color: "ink",
      size: 2,
    });
    expect(even).toHaveLength(1);
    const varied = strokeToPaths({
      points: [
        [0, 0, 0.1],
        [10, 0, 0.1],
        [20, 0, 1],
        [30, 0, 1],
      ],
      color: "ink",
      size: 3,
    });
    expect(varied.length).toBe(2);
    expect(varied[0].width).toBeLessThan(varied[1].width);
    // A single dot still draws.
    expect(
      strokeToPaths({ points: [[5, 5, 0.5]], color: "ink", size: 1 })[0].d,
    ).toContain("M5 5");
  });

  it("repairs malformed data", () => {
    const fixed = normaliseSketch({
      strokes: [
        {
          points: [
            [1, 2],
            [3, "x"],
          ],
          color: 4,
          size: 9,
        },
        { points: [] },
        null,
      ],
      width: 300,
      height: 200,
    } as never);
    expect(fixed).toEqual({
      strokes: [{ points: [[1, 2, 0.5]], color: "ink", size: 2 }],
      width: 300,
      height: 200,
    });
  });
});
