"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Check, Eraser, PenLine, Redo2, Undo2 } from "lucide-react";

import type { SketchData, SketchStroke } from "../types";
import { useCardDraft } from "../useCardDraft";
import { useFloatingPosition } from "../useFloatingPosition";
import type { SketchColor } from "./strokes";
import {
  appendPoint,
  canAddStroke,
  eraseAt,
  finishStroke,
  normaliseSketch,
  PEN_SIZES,
  penWidth,
  roundPoint,
  SKETCH_COLORS,
  sketchColorValue,
  strokeToPaths,
} from "./strokes";

const StrokeView = memo(function StrokeView({
  stroke,
}: {
  stroke: SketchStroke;
}) {
  const color = sketchColorValue(stroke.color);
  return (
    <>
      {strokeToPaths(stroke).map((p, i) => (
        <path
          key={i}
          d={p.d}
          stroke={color}
          strokeWidth={p.width}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ))}
    </>
  );
});

const BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-foreground/80 hover:bg-accent hover:text-foreground disabled:opacity-30 [@media(pointer:coarse)]:size-9";

export interface SketchSurfaceProps {
  data: SketchData;
  editing: boolean;
  readOnly?: boolean;
  /** The card's current size: the drawing space for a first stroke. */
  width: number;
  height: number;
  onChange: (data: SketchData) => void;
  onExitEdit: () => void;
  /** "none" stretches with the box (image annotations). */
  preserveAspectRatio?: string;
  /** Float the tools above this element. */
  anchorRef: React.RefObject<HTMLElement | null>;
  className?: string;
}

export default function SketchSurface({
  data,
  editing,
  readOnly,
  width,
  height,
  onChange,
  onExitEdit,
  preserveAspectRatio = "xMidYMid meet",
  anchorRef,
  className,
}: SketchSurfaceProps) {
  const { t } = useTranslation();
  const normalised = useMemo(() => normaliseSketch(data), [data]);
  const [sketch, setSketch] = useCardDraft(normalised, editing, onChange);
  const canDraw = editing && !readOnly;
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [size, setSize] = useState(2);
  const [color, setColor] = useState<SketchColor>("ink");
  const [live, setLive] = useState<SketchStroke | null>(null);
  const [full, setFull] = useState(false);
  // Undo and redo within this editing session.
  const history = useRef<{ past: SketchData[]; future: SketchData[] }>({
    past: [],
    future: [],
  });
  const [, forceRender] = useState(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const pos = useFloatingPosition(canDraw ? anchorRef : undefined, barRef);
  const sketchRef = useRef(sketch);
  sketchRef.current = sketch;

  const spaceWidth = sketch.width ?? Math.max(1, Math.round(width));
  const spaceHeight = sketch.height ?? Math.max(1, Math.round(height));

  useEffect(() => {
    if (!canDraw) {
      history.current = { past: [], future: [] };
      setLive(null);
      return;
    }
    svgRef.current?.parentElement?.focus({ preventScroll: true });
  }, [canDraw]);

  const commit = (next: SketchData) => {
    history.current.past.push(sketchRef.current);
    if (history.current.past.length > 100) history.current.past.shift();
    history.current.future = [];
    setSketch(next);
  };
  const undo = () => {
    const prev = history.current.past.pop();
    if (!prev) return;
    history.current.future.push(sketchRef.current);
    setSketch(prev);
    forceRender((n) => n + 1);
  };
  const redo = () => {
    const next = history.current.future.pop();
    if (!next) return;
    history.current.past.push(sketchRef.current);
    setSketch(next);
    forceRender((n) => n + 1);
  };

  const toSpace = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const pt = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: pt.x, y: pt.y };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!canDraw || e.button !== 0) return;
    // One pointer at a time; a second finger doesn't draw.
    if (live) return;
    e.preventDefault();
    e.stopPropagation();
    const svg = e.currentTarget;
    // Keys (undo, Escape) go to the surface after drawing.
    svg.parentElement?.focus({ preventScroll: true });
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone (or synthetic); events still arrive.
    }
    const pointerId = e.pointerId;
    const usePressure = e.pointerType === "pen";
    // A pen's eraser end (buttons bit 32) erases too.
    const erasing = tool === "eraser" || (e.buttons & 32) !== 0;
    const start = sketchRef.current;
    let strokes = start.strokes;
    const stroke: SketchStroke = { points: [], color, size };
    let frame = 0;

    const add = (ev: PointerEvent) => {
      const p = toSpace(ev.clientX, ev.clientY);
      if (!p) return;
      if (erasing) {
        const next = eraseAt(strokes, p.x, p.y, penWidth(4));
        if (next.length !== strokes.length) {
          strokes = next;
          setSketch({ ...sketchRef.current, strokes });
        }
        return;
      }
      appendPoint(
        stroke.points,
        roundPoint(p.x, p.y, usePressure ? ev.pressure : 0.5),
      );
    };
    const render = () => {
      frame = 0;
      if (!erasing) setLive({ ...stroke, points: [...stroke.points] });
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const events = ev.getCoalescedEvents?.() ?? [ev];
      for (const coalesced of events.length ? events : [ev]) add(coalesced);
      if (!frame) frame = requestAnimationFrame(render);
    };
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      svg.removeEventListener("pointermove", onMove);
      svg.removeEventListener("pointerup", onEnd);
      svg.removeEventListener("pointercancel", onEnd);
      cancelAnimationFrame(frame);
      setLive(null);
      if (erasing) {
        if (strokes !== start.strokes) {
          // One undo step for the whole erase gesture.
          history.current.past.push(start);
          history.current.future = [];
          setSketch({ ...sketchRef.current, strokes });
        }
        return;
      }
      if (stroke.points.length === 0) return;
      const finished = finishStroke(stroke);
      if (!canAddStroke(sketchRef.current.strokes, finished.points.length)) {
        setFull(true);
        return;
      }
      commit({
        ...sketchRef.current,
        strokes: [...sketchRef.current.strokes, finished],
        width: spaceWidth,
        height: spaceHeight,
      });
    };
    add(e.nativeEvent);
    svg.addEventListener("pointermove", onMove);
    svg.addEventListener("pointerup", onEnd);
    svg.addEventListener("pointercancel", onEnd);
    render();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!canDraw) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onExitEdit();
    } else if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      e.stopPropagation();
      redo();
    }
  };

  const tools = canDraw && (
    <div
      ref={barRef}
      data-card-interactive
      role="toolbar"
      tabIndex={-1}
      aria-label={t("canvases.cards.sketch_tools")}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown}
      className={cn(
        "fixed z-50 flex max-w-[calc(100vw-1rem)] items-center gap-0.5 overflow-x-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg",
        !pos && "invisible",
      )}
      style={pos ? { top: pos.top, left: pos.left } : undefined}
    >
      <button
        type="button"
        className={cn(BUTTON, tool === "pen" && "bg-accent")}
        aria-pressed={tool === "pen"}
        title={t("canvases.cards.pen")}
        aria-label={t("canvases.cards.pen")}
        onClick={() => setTool("pen")}
      >
        <PenLine className="size-4" />
      </button>
      <button
        type="button"
        className={cn(BUTTON, tool === "eraser" && "bg-accent")}
        aria-pressed={tool === "eraser"}
        title={t("canvases.cards.eraser")}
        aria-label={t("canvases.cards.eraser")}
        onClick={() => setTool("eraser")}
      >
        <Eraser className="size-4" />
      </button>
      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />
      {PEN_SIZES.map((s) => (
        <button
          key={s}
          type="button"
          className={cn(BUTTON, tool === "pen" && size === s && "bg-accent")}
          aria-pressed={size === s}
          title={t("canvases.cards.pen_size", { size: s })}
          aria-label={t("canvases.cards.pen_size", { size: s })}
          onClick={() => {
            setSize(s);
            setTool("pen");
          }}
        >
          <span
            className="rounded-full bg-current"
            style={{ width: 2 + s * 3, height: 2 + s * 3 }}
          />
        </button>
      ))}
      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />
      {SKETCH_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          className={cn(BUTTON)}
          aria-pressed={color === c}
          title={t(`canvases.cards.ink.${c}`)}
          aria-label={t(`canvases.cards.ink.${c}`)}
          onClick={() => {
            setColor(c);
            setTool("pen");
          }}
        >
          <span
            className={cn(
              "size-4 rounded-full ring-offset-1 ring-offset-popover",
              color === c && tool === "pen" && "ring-2 ring-primary",
            )}
            style={{ background: sketchColorValue(c) }}
          />
        </button>
      ))}
      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />
      <button
        type="button"
        className={BUTTON}
        disabled={history.current.past.length === 0}
        title={t("canvases.cards.undo")}
        aria-label={t("canvases.cards.undo")}
        onClick={undo}
      >
        <Undo2 className="size-4" />
      </button>
      <button
        type="button"
        className={BUTTON}
        disabled={history.current.future.length === 0}
        title={t("canvases.cards.redo")}
        aria-label={t("canvases.cards.redo")}
        onClick={redo}
      >
        <Redo2 className="size-4" />
      </button>
      <button
        type="button"
        className={BUTTON}
        title={t("canvases.cards.done")}
        aria-label={t("canvases.cards.done")}
        onClick={onExitEdit}
      >
        <Check className="size-4" />
      </button>
      {full && (
        <span className="px-2 text-xs text-muted-foreground">
          {t("canvases.cards.sketch_full")}
        </span>
      )}
    </div>
  );

  return (
    <div
      role="presentation"
      tabIndex={canDraw ? -1 : undefined}
      onKeyDown={onKeyDown}
      className={cn("size-full outline-none", className)}
      onPointerDown={(e) => canDraw && e.stopPropagation()}
      onDoubleClick={(e) => canDraw && e.stopPropagation()}
    >
      <svg
        ref={svgRef}
        role="img"
        aria-label={t("canvases.cards.sketch")}
        viewBox={`0 0 ${spaceWidth} ${spaceHeight}`}
        preserveAspectRatio={preserveAspectRatio}
        className={cn(
          "block size-full",
          canDraw
            ? tool === "eraser"
              ? "cursor-cell touch-none"
              : "cursor-crosshair touch-none"
            : "pointer-events-none",
        )}
        onPointerDown={onPointerDown}
      >
        {sketch.strokes.map((stroke, i) => (
          <StrokeView key={i} stroke={stroke} />
        ))}
        {live && <StrokeView stroke={live} />}
      </svg>
      {tools && createPortal(tools, document.body)}
    </div>
  );
}
