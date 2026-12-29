"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

import type { LibraryDragPayload } from "../canvasDnd";
import type { DragGesture } from "./dragGesture";
import { useCanvasDnd } from "../canvasDnd";
import { createDragGesture, LONG_PRESS_MS } from "./dragGesture";

const PREVIEW_MAX_WIDTH = 240;
const PREVIEW_MAX_HEIGHT = 320;

interface PreviewState {
  payload: LibraryDragPayload;
  origin: DOMRect;
  width: number;
  height: number;
  /** Pointer position inside the preview, so it stays where it was grabbed. */
  grabX: number;
  grabY: number;
  /** Pointer when the drag started. */
  x: number;
  y: number;
}

type Outcome = "drop" | "return";

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

interface Active {
  pointerId: number;
  gesture: DragGesture;
  payload: LibraryDragPayload;
  element: HTMLElement;
  startX: number;
  startY: number;
  x: number;
  y: number;
  timer: number | null;
  /** Escape cancelled the drag; waiting for the pointer to come up. */
  cancelled: boolean;
  cleanup: () => void;
}

/**
 * Pointer handling for dragging library cards onto the canvas through
 * `useCanvasDnd`, plus the single preview that follows the pointer.
 */
export function useLibraryDrag() {
  const activeRef = useRef<Active | null>(null);
  const suppressClickRef = useRef(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const previewApi = useRef<{
    moveTo: (x: number, y: number) => void;
    finish: (outcome: Outcome) => void;
  } | null>(null);

  const endGesture = useCallback((dragged: boolean) => {
    const active = activeRef.current;
    if (!active) return;
    active.cleanup();
    activeRef.current = null;
    if (dragged) {
      // The click that follows this pointerup must not open the card.
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
  }, []);

  const begin = useCallback((active: Active) => {
    const rect = active.element.getBoundingClientRect();
    const scale = Math.min(
      1,
      PREVIEW_MAX_WIDTH / rect.width,
      PREVIEW_MAX_HEIGHT / rect.height,
    );
    setPreview({
      payload: active.payload,
      origin: rect,
      width: rect.width * scale,
      height: rect.height * scale,
      grabX: (active.startX - rect.left) * scale,
      grabY: (active.startY - rect.top) * scale,
      x: active.x,
      y: active.y,
    });
    useCanvasDnd.getState().start(active.payload, active.x, active.y);
    if (active.gesture.pointerType === "touch") navigator.vibrate?.(8);
  }, []);

  const cancelDrag = useCallback(() => {
    useCanvasDnd.getState().cancel();
    previewApi.current?.finish("return");
  }, []);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>, payload: LibraryDragPayload) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (activeRef.current) return;
      const element = e.currentTarget;
      const gesture = createDragGesture(e.pointerType, e.clientX, e.clientY);

      const onMove = (ev: PointerEvent) => {
        const a = activeRef.current;
        if (!a || ev.pointerId !== a.pointerId || a.cancelled) return;
        a.x = ev.clientX;
        a.y = ev.clientY;
        switch (a.gesture.move(ev.clientX, ev.clientY)) {
          case "start":
            begin(a);
            break;
          case "move":
            useCanvasDnd.getState().move(ev.clientX, ev.clientY);
            previewApi.current?.moveTo(ev.clientX, ev.clientY);
            break;
          case "abort":
            endGesture(false);
            break;
        }
      };
      const onUp = (ev: PointerEvent) => {
        const a = activeRef.current;
        if (!a || ev.pointerId !== a.pointerId) return;
        const dragged = a.gesture.status === "dragging";
        if (dragged && !a.cancelled) {
          const dnd = useCanvasDnd.getState();
          dnd.move(ev.clientX, ev.clientY);
          const over = useCanvasDnd.getState().overTarget;
          dnd.end(ev.clientX, ev.clientY);
          previewApi.current?.finish(over ? "drop" : "return");
        }
        endGesture(dragged);
      };
      const onCancel = (ev: PointerEvent) => {
        const a = activeRef.current;
        if (!a || ev.pointerId !== a.pointerId) return;
        const dragged = a.gesture.status === "dragging";
        if (dragged && !a.cancelled) cancelDrag();
        endGesture(dragged);
      };
      const onKey = (ev: KeyboardEvent) => {
        const a = activeRef.current;
        if (ev.key !== "Escape" || !a || a.gesture.status !== "dragging") {
          return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        if (!a.cancelled) {
          a.cancelled = true;
          cancelDrag();
        }
      };
      // Once a touch drag runs, keep the page from scrolling under it.
      const onTouchMove = (ev: TouchEvent) => {
        if (activeRef.current?.gesture.status === "dragging") {
          ev.preventDefault();
        }
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKey, true);
      document.addEventListener("touchmove", onTouchMove, { passive: false });

      const active: Active = {
        pointerId: e.pointerId,
        gesture,
        payload,
        element,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        timer: null,
        cancelled: false,
        cleanup: () => {
          if (active.timer !== null) window.clearTimeout(active.timer);
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onCancel);
          window.removeEventListener("keydown", onKey, true);
          document.removeEventListener("touchmove", onTouchMove);
        },
      };
      if (e.pointerType === "touch") {
        active.timer = window.setTimeout(() => {
          active.timer = null;
          if (activeRef.current === active && gesture.longPress()) {
            begin(active);
          }
        }, LONG_PRESS_MS);
      }
      activeRef.current = active;
    },
    [begin, cancelDrag, endGesture],
  );

  // Unmounting mid-drag (e.g. the panel closes) must not leave a drag behind.
  useEffect(
    () => () => {
      const a = activeRef.current;
      if (!a) return;
      if (a.gesture.status === "dragging" && !a.cancelled) {
        useCanvasDnd.getState().cancel();
      }
      a.cleanup();
      activeRef.current = null;
    },
    [],
  );

  /** Call first in a card's click handler; true means ignore the click. */
  const shouldIgnoreClick = useCallback(() => suppressClickRef.current, []);

  const overlay = preview ? (
    <DragPreview
      key={preview.payload.bookmarkId + preview.origin.top}
      state={preview}
      apiRef={previewApi}
      onDone={() => setPreview(null)}
    />
  ) : null;

  return { onPointerDown, shouldIgnoreClick, overlay };
}

function DragPreview({
  state,
  apiRef,
  onDone,
}: {
  state: PreviewState;
  apiRef: React.MutableRefObject<{
    moveTo: (x: number, y: number) => void;
    finish: (outcome: Outcome) => void;
  } | null>;
  onDone: () => void;
}) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const overTarget = useCanvasDnd((s) => s.overTarget);
  const [lifted, setLifted] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const pos = useRef({ x: state.x, y: state.y });
  const finished = useRef(false);

  const transformFor = (x: number, y: number) =>
    `translate3d(${x - state.grabX}px, ${y - state.grabY}px, 0)`;

  useEffect(() => {
    const outer = outerRef.current;
    if (!outer) return;
    outer.style.transform = transformFor(pos.current.x, pos.current.y);
    let frame = 0;
    const reduced = prefersReducedMotion();
    // Lift from the card's size and place on the next frame so it animates.
    const lift = requestAnimationFrame(() => setLifted(true));

    apiRef.current = {
      moveTo: (x, y) => {
        pos.current = { x, y };
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          outer.style.transform = transformFor(pos.current.x, pos.current.y);
        });
      },
      finish: (outcome) => {
        if (finished.current) return;
        finished.current = true;
        cancelAnimationFrame(frame);
        frame = 0;
        if (reduced) {
          onDone();
          return;
        }
        const inner = innerRef.current;
        let animation: Animation;
        if (outcome === "drop") {
          // Settle into place where it was dropped.
          animation =
            inner?.animate(
              [
                { transform: "scale(1.05) rotate(-2deg)", opacity: 1 },
                { transform: "scale(0.96) rotate(0deg)", opacity: 0 },
              ],
              {
                duration: 180,
                easing: "cubic-bezier(0.2, 0, 0, 1)",
                fill: "forwards",
              },
            ) ?? outer.animate([{ opacity: 1 }, { opacity: 0 }], 150);
        } else {
          // Fly back to the card it came from.
          const o = state.origin;
          const s = o.width / state.width;
          animation = outer.animate(
            [
              { transform: outer.style.transform, opacity: 1 },
              {
                transform: `translate3d(${o.left}px, ${o.top}px, 0) scale(${s})`,
                opacity: 0.2,
              },
            ],
            {
              duration: 220,
              easing: "cubic-bezier(0.3, 0, 0, 1)",
              fill: "forwards",
            },
          );
          inner?.animate(
            [{ transform: "scale(1.05) rotate(-2deg)" }, { transform: "none" }],
            { duration: 220, fill: "forwards" },
          );
        }
        animation.onfinish = onDone;
        animation.oncancel = onDone;
      },
    };
    return () => {
      cancelAnimationFrame(lift);
      cancelAnimationFrame(frame);
      apiRef.current = null;
    };
    // The preview is keyed per drag; it sets itself up once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { payload } = state;
  const showImage = payload.preview.imageUrl && !imageFailed;
  return createPortal(
    <div
      ref={outerRef}
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-[1000] [transform-origin:0_0]"
      style={{ width: state.width }}
    >
      <div
        ref={innerRef}
        style={{ transformOrigin: `${state.grabX}px ${state.grabY}px` }}
        className={cn(
          "overflow-hidden rounded-lg border bg-card text-card-foreground shadow-md",
          "transition-[transform,box-shadow] duration-150 ease-out motion-reduce:transition-none",
          lifted &&
            "rotate-[-2deg] scale-105 shadow-2xl motion-reduce:rotate-0 motion-reduce:scale-100",
          overTarget && "ring-2 ring-primary",
        )}
      >
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={payload.preview.imageUrl!}
            alt=""
            draggable={false}
            className="block max-h-[260px] w-full object-cover"
            onError={() => setImageFailed(true)}
          />
        ) : null}
        <div className="px-2.5 py-2">
          <div className="line-clamp-2 text-sm font-medium">
            {payload.preview.title}
          </div>
          {payload.preview.subtitle && (
            <div className="truncate text-xs text-muted-foreground">
              {payload.preview.subtitle}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
