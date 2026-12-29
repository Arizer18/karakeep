"use client";

import { useRef } from "react";

import type { SketchData } from "../types";
import SketchSurface from "./SketchSurface";

/**
 * Drawing over an image card. Position it over the image (it fills its
 * parent); the strokes stretch with the image. Store `annotation` where the
 * frame likes (e.g. the bookmark card's `data.annotation`).
 */
export default function ImageAnnotationLayer({
  annotation,
  width,
  height,
  editing,
  readOnly,
  onChange,
  onExitEdit,
}: {
  annotation: SketchData | undefined;
  /** The image's current size on the board. */
  width: number;
  height: number;
  editing: boolean;
  readOnly?: boolean;
  onChange: (annotation: SketchData) => void;
  onExitEdit: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  if (!editing && !annotation?.strokes?.length) return null;
  return (
    <div
      ref={rootRef}
      data-card-body="annotation"
      className="absolute inset-0 text-white [filter:drop-shadow(0_0_1px_rgb(0_0_0/0.6))]"
    >
      <SketchSurface
        data={annotation ?? { strokes: [] }}
        editing={editing}
        readOnly={readOnly}
        width={width}
        height={height}
        onChange={onChange}
        onExitEdit={onExitEdit}
        preserveAspectRatio="none"
        anchorRef={rootRef}
      />
    </div>
  );
}
