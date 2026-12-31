"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { View } from "./canvasGeometry";
import type { ResizeHandle } from "./CanvasItemView";
import type { CanvasIndex } from "./canvasLayout";
import type { Box, CanvasItem, ConnectorEnd, Point } from "./canvasTypes";
import { INTERACTIVE_SELECTOR } from "./canvasCardBodies";
import {
  anchorOf,
  boxFrom,
  clampZoom,
  connectorBox,
  connectorGeometry,
  containsPoint,
  edgePoint,
  intersects,
  itemBox,
  toWorld,
} from "./canvasGeometry";
import {
  isLocked,
  moveIntoColumn,
  moveItems,
  releaseFromColumns,
} from "./canvasItemOps";
import {
  attachBox,
  canJoinColumn,
  columnAt,
  columnDropSlot,
  columnOf,
  isHidden,
} from "./canvasLayout";
import { boardCanvasId, connectorData } from "./canvasTypes";

export interface CanvasOverlay {
  /** Marquee being drawn (world coordinates). */
  marquee: Box | null;
  /** Where dragged cards go in a column (world coordinates). */
  dropLine: { x: number; y: number; width: number } | null;
  /** The board card dragged cards would move into. */
  dropBoardKey: string | null;
  /** The breadcrumb (canvas id) dragged cards would move to. */
  dropCrumbId: string | null;
  /** A line being drawn from a card. */
  connect: { a: Point; b: Point; targetKey: string | null } | null;
  /** Cards being dragged. */
  lifted: ReadonlySet<string>;
}

export const emptyOverlay: CanvasOverlay = {
  marquee: null,
  dropLine: null,
  dropBoardKey: null,
  dropCrumbId: null,
  connect: null,
  lifted: new Set(),
};

export interface InteractionDeps {
  items: CanvasItem[];
  index: CanvasIndex;
  view: View;
  selection: ReadonlySet<string>;
  editingKey: string | null;
  readOnly: boolean;
  setSelection: (keys: ReadonlySet<string>) => void;
  setEditing: (key: string | null) => void;
  updateItems: (fn: (prev: CanvasItem[]) => CanvasItem[]) => void;
  updateView: (fn: (prev: View) => View) => void;
  /** Records an undo step (the state before the gesture's change). */
  record: () => void;
  setFloating: (keys: ReadonlySet<string>) => void;
  setOverlay: (o: Partial<CanvasOverlay>) => void;
  /** Copies `keys` in place; returns the copies' keys (old key -> new). */
  duplicateInPlace: (keys: ReadonlySet<string>) => Map<string, string>;
  onDoubleClickCanvas: (p: Point) => void;
  onDoubleClickItem: (item: CanvasItem) => void;
  onMoveToBoard: (keys: ReadonlySet<string>, canvasId: string) => void;
  onCreateLine: (fromKey: string, to: ConnectorEnd) => void;
  onContextMenu: (clientX: number, clientY: number, key: string | null) => void;
  currentCanvasId: string;
}

type Gesture =
  | { type: "pan"; startX: number; startY: number; orig: View; touch: boolean }
  | {
      type: "marquee";
      start: Point;
      startX: number;
      startY: number;
      additive: boolean;
      base: ReadonlySet<string>;
    }
  | {
      type: "move";
      startX: number;
      startY: number;
      downKey: string;
      collapseTo: string | null;
      keys: ReadonlySet<string>;
      started: boolean;
      longPressed: boolean;
      alt: boolean;
      touch: boolean;
      origin: Map<string, CanvasItem>;
      floating: ReadonlySet<string>;
      drop:
        | { type: "board"; canvasId: string }
        | { type: "column"; key: string; index: number }
        | null;
    }
  | {
      type: "resize";
      key: string;
      handle: ResizeHandle;
      startX: number;
      startY: number;
      orig: CanvasItem;
      started: boolean;
    }
  | {
      type: "connect";
      fromKey: string;
      startX: number;
      startY: number;
      target: string | null;
      anchor: Point | undefined;
    }
  | {
      type: "end";
      lineKey: string;
      end: "from" | "to";
      startX: number;
      startY: number;
      started: boolean;
    }
  | {
      type: "curve";
      lineKey: string;
      startX: number;
      startY: number;
      started: boolean;
    }
  | {
      type: "pinch";
      dist: number;
      centre: Point;
      orig: View;
    };

const MIN_SIZE: Record<string, { w: number; h: number }> = {
  column: { w: 160, h: 60 },
  default: { w: 60, h: 40 },
};
const LONG_PRESS_MS = 500;
const HOLD_TO_ANCHOR_MS = 600;
const DOUBLE_TAP_MS = 350;

const elementAt = (target: EventTarget | null) =>
  target instanceof Element ? target : null;

/**
 * Pointer gestures on the canvas surface: select (click, Shift-click,
 * marquee, long-press), move (with Alt to copy, into columns, boards and
 * breadcrumbs), resize, draw and edit lines, pan (Space, middle button,
 * touch) and pinch zoom. Everything goes through the surface, which captures
 * the pointer, so gestures continue outside the card or handle.
 */
export function useCanvasInteractions(
  surfaceRef: React.RefObject<HTMLDivElement | null>,
  deps: InteractionDeps,
) {
  const d = useRef(deps);
  d.current = deps;
  const gesture = useRef<Gesture | null>(null);
  const touches = useRef(new Map<number, Point>());
  const lastTap = useRef<{
    key: string;
    at: number;
    x: number;
    y: number;
  } | null>(null);
  const timer = useRef<number | null>(null);
  const lastPointerType = useRef<string>("mouse");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const space = useRef(false);
  space.current = spaceHeld;

  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const surfacePoint = (clientX: number, clientY: number) => {
    const r = surfaceRef.current!.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };
  const worldPoint = (clientX: number, clientY: number) => {
    const s = surfacePoint(clientX, clientY);
    return toWorld(d.current.view, s.x, s.y);
  };

  /** True on the second tap of a double tap on the same target. */
  const isDoubleTap = (key: string, x: number, y: number) => {
    const now = Date.now();
    const prev = lastTap.current;
    if (
      prev &&
      prev.key === key &&
      now - prev.at < DOUBLE_TAP_MS &&
      Math.hypot(prev.x - x, prev.y - y) < 10
    ) {
      lastTap.current = null;
      return true;
    }
    lastTap.current = { key, at: now, x, y };
    return false;
  };

  /** The topmost visible card under a world point. */
  const cardAt = (p: Point, exclude: ReadonlySet<string>) => {
    const { items, index } = d.current;
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i]!;
      if (item.kind === "connector" || exclude.has(item.key)) continue;
      if (isHidden(index, item)) continue;
      if (containsPoint(itemBox(item), p)) {
        // A column's cards are drawn above the column.
        if (item.kind === "column") {
          const kid = (index.children.get(item.key) ?? []).find(
            (k) => !exclude.has(k.key) && containsPoint(itemBox(k), p),
          );
          if (kid) return kid;
        }
        if (columnOf(index, item)) continue;
        return item;
      }
    }
    // Cards in columns aren't found above when their column is lower down.
    for (const item of items) {
      if (
        columnOf(index, item) &&
        !exclude.has(item.key) &&
        !isHidden(index, item) &&
        containsPoint(itemBox(item), p)
      ) {
        return item;
      }
    }
    return undefined;
  };

  const capturePointer = (pointerId: number) => {
    try {
      surfaceRef.current?.setPointerCapture(pointerId);
    } catch {
      // Not an active pointer (e.g. it was released already).
    }
  };

  const finish = (pointerId: number) => {
    clearTimer();
    gesture.current = null;
    const el = surfaceRef.current;
    if (el?.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
  };

  const startPinch = () => {
    const pts = [...touches.current.values()];
    if (pts.length < 2) return;
    const [p1, p2] = pts as [Point, Point];
    const g = gesture.current;
    // A card drag or marquee in progress ends where it is.
    if (g?.type === "move" && g.started) endMove(g, null);
    clearTimer();
    d.current.setOverlay({ marquee: null, connect: null });
    gesture.current = {
      type: "pinch",
      dist: Math.hypot(p1.x - p2.x, p1.y - p2.y),
      centre: surfacePoint((p1.x + p2.x) / 2, (p1.y + p2.y) / 2),
      orig: d.current.view,
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const deps = d.current;
    lastPointerType.current = e.pointerType;
    const touch = e.pointerType === "touch";
    if (!touch && e.button !== 0 && e.button !== 1) return;
    const target = elementAt(e.target);
    if (!target || target.closest("[data-canvas-ui]")) return;
    if (touch) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size >= 2) {
        capturePointer(e.pointerId);
        startPinch();
        return;
      }
    }
    // Controls inside cards keep their own behaviour.
    if (
      target.closest(INTERACTIVE_SELECTOR) &&
      target.closest("[data-canvas-item],[data-connector-key]")
    ) {
      return;
    }
    const capture = () => capturePointer(e.pointerId);
    const base = { startX: e.clientX, startY: e.clientY };

    if (space.current || e.button === 1) {
      e.preventDefault();
      gesture.current = { type: "pan", ...base, orig: deps.view, touch };
      capture();
      return;
    }

    const cardEl = target.closest<HTMLElement>("[data-canvas-item]");
    const handle = target.closest<HTMLElement>("[data-handle]");
    const lineHandle = target.closest<HTMLElement>("[data-connector-handle]");
    const lineEnd = target.closest<Element>("[data-line-end]");
    const curve = target.closest<Element>("[data-line-curve]");
    const lineEl = target.closest<Element>("[data-connector-key]");

    if (!deps.readOnly && lineHandle) {
      e.preventDefault();
      gesture.current = {
        type: "connect",
        fromKey: lineHandle.dataset.connectorHandle!,
        ...base,
        target: null,
        anchor: undefined,
      };
      capture();
      return;
    }
    if (!deps.readOnly && handle && cardEl) {
      const item = deps.index.byKey.get(cardEl.dataset.canvasItem!);
      if (!item) return;
      e.preventDefault();
      gesture.current = {
        type: "resize",
        key: item.key,
        handle: handle.dataset.handle as ResizeHandle,
        ...base,
        orig: item,
        started: false,
      };
      capture();
      return;
    }
    if (!deps.readOnly && lineEnd) {
      e.preventDefault();
      gesture.current = {
        type: "end",
        lineKey: lineEnd.getAttribute("data-line-key")!,
        end: lineEnd.getAttribute("data-line-end") as "from" | "to",
        ...base,
        started: false,
      };
      capture();
      return;
    }
    if (!deps.readOnly && curve) {
      e.preventDefault();
      gesture.current = {
        type: "curve",
        lineKey: curve.getAttribute("data-line-curve")!,
        ...base,
        started: false,
      };
      capture();
      return;
    }

    const key =
      cardEl?.dataset.canvasItem ?? lineEl?.getAttribute("data-connector-key");
    if (key) {
      if (deps.editingKey === key) return; // Editing: the body handles it.
      if (deps.editingKey) deps.setEditing(null);
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      let selection = deps.selection;
      const wasSelected = selection.has(key);
      if (additive) {
        const next = new Set(selection);
        if (wasSelected) next.delete(key);
        else next.add(key);
        deps.setSelection(next);
        if (wasSelected) return;
        selection = next;
      } else if (!wasSelected) {
        selection = new Set([key]);
        deps.setSelection(selection);
      }
      if (!touch) e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      gesture.current = {
        type: "move",
        ...base,
        downKey: key,
        collapseTo: wasSelected && !additive ? key : null,
        keys: selection,
        started: false,
        longPressed: false,
        alt: e.altKey,
        touch,
        origin: new Map(),
        floating: new Set(),
        drop: null,
      };
      if (touch) {
        // Long-press adds to (or takes from) the selection.
        timer.current = window.setTimeout(() => {
          const g = gesture.current;
          if (g?.type !== "move" || g.started) return;
          g.longPressed = true;
          const next = new Set(d.current.selection);
          if (next.has(key) && next.size > 1) next.delete(key);
          else next.add(key);
          d.current.setSelection(next);
          navigator.vibrate?.(10);
        }, LONG_PRESS_MS);
      }
      capture();
      return;
    }

    // Empty canvas.
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (deps.editingKey) deps.setEditing(null);
    if (touch) {
      // One finger pans; a long-press starts a marquee.
      gesture.current = { type: "pan", ...base, orig: deps.view, touch };
      timer.current = window.setTimeout(() => {
        const g = gesture.current;
        if (g?.type !== "pan") return;
        d.current.updateView(() => g.orig);
        gesture.current = {
          type: "marquee",
          start: worldPoint(g.startX, g.startY),
          startX: g.startX,
          startY: g.startY,
          additive: true,
          base: d.current.selection,
        };
        navigator.vibrate?.(10);
      }, LONG_PRESS_MS);
    } else {
      e.preventDefault();
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      gesture.current = {
        type: "marquee",
        start: worldPoint(e.clientX, e.clientY),
        ...base,
        additive,
        base: additive ? deps.selection : new Set(),
      };
    }
    capture();
  };

  const startMove = (g: Extract<Gesture, { type: "move" }>) => {
    const deps = d.current;
    g.started = true;
    clearTimer();
    deps.record();
    let keys = new Set(
      [...g.keys].filter((k) => {
        const item = deps.index.byKey.get(k);
        return item && !isLocked(item);
      }),
    );
    let origin = new Map(
      deps.items.filter((i) => keys.has(i.key)).map((i) => [i.key, i]),
    );
    if (g.alt && !deps.readOnly) {
      // Alt-drag moves copies; the originals stay.
      const copies = deps.duplicateInPlace(keys);
      origin = new Map(
        [...origin].map(([k, item]) => {
          const nk = copies.get(k) ?? k;
          return [nk, { ...item, key: nk }];
        }),
      );
      keys = new Set(origin.keys());
      deps.setSelection(new Set(keys));
    }
    g.keys = keys;
    g.origin = origin;
    // Cards dragged out of a column float until dropped.
    g.floating = new Set(
      [...keys].filter((k) => {
        const item = deps.index.byKey.get(k);
        const col = item && columnOf(deps.index, item);
        return col && !keys.has(col.key);
      }),
    );
    // Copies aren't in the index yet: those of column cards float too.
    if (g.alt) {
      for (const [k, item] of origin) {
        if (item.parentItemId && !keys.has(item.parentItemId)) {
          (g.floating as Set<string>).add(k);
        }
      }
    }
    deps.setFloating(g.floating);
    deps.setOverlay({ lifted: keys });
  };

  const findDrop = (
    g: Extract<Gesture, { type: "move" }>,
    clientX: number,
    clientY: number,
  ) => {
    const deps = d.current;
    const crumb = document
      .elementsFromPoint(clientX, clientY)
      .map((el) => el.closest<HTMLElement>("[data-breadcrumb-id]"))
      .find(Boolean);
    const crumbId = crumb?.dataset.breadcrumbId;
    if (crumbId && crumbId !== deps.currentCanvasId) {
      g.drop = { type: "board", canvasId: crumbId };
      deps.setOverlay({
        dropCrumbId: crumbId,
        dropBoardKey: null,
        dropLine: null,
      });
      return;
    }
    const p = worldPoint(clientX, clientY);
    const under = cardAt(p, g.keys);
    const boardId = under ? boardCanvasId(under) : null;
    if (under && boardId) {
      g.drop = { type: "board", canvasId: boardId };
      deps.setOverlay({
        dropBoardKey: under.key,
        dropCrumbId: null,
        dropLine: null,
      });
      return;
    }
    const moving = [...g.keys].map((k) => g.origin.get(k)!).filter(Boolean);
    const joinable =
      moving.length > 0 &&
      moving.every((i) => canJoinColumn(i) || i.kind === "connector") &&
      moving.some(canJoinColumn);
    const col = joinable ? columnAt(deps.items, p, g.keys) : undefined;
    if (col) {
      const slot = columnDropSlot(deps.index, col, p.y, g.keys);
      g.drop = { type: "column", key: col.key, index: slot.index };
      deps.setOverlay({
        dropLine: { x: col.x + 8, y: slot.lineY, width: col.width - 16 },
        dropBoardKey: null,
        dropCrumbId: null,
      });
      return;
    }
    g.drop = null;
    deps.setOverlay({ dropLine: null, dropBoardKey: null, dropCrumbId: null });
  };

  const endMove = (
    g: Extract<Gesture, { type: "move" }>,
    drop: typeof g.drop,
  ) => {
    const deps = d.current;
    deps.setFloating(new Set());
    deps.setOverlay({
      lifted: new Set(),
      dropLine: null,
      dropBoardKey: null,
      dropCrumbId: null,
    });
    if (drop?.type === "board") {
      // Back in place; the move to the other board takes them away.
      deps.updateItems((prev) => moveItems(prev, g.origin, 0, 0));
      deps.onMoveToBoard(g.keys, drop.canvasId);
    } else if (drop?.type === "column") {
      deps.updateItems((prev) =>
        moveIntoColumn(prev, g.keys, drop.key, drop.index),
      );
    } else {
      deps.updateItems((prev) => releaseFromColumns(prev, g.floating));
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const deps = d.current;
    if (touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    const g = gesture.current;
    if (!g) return;
    const dx = e.clientX - ("startX" in g ? g.startX : 0);
    const dy = e.clientY - ("startY" in g ? g.startY : 0);
    const dist = Math.hypot(dx, dy);
    const zoom = deps.view.zoom;

    switch (g.type) {
      case "pinch": {
        const pts = [...touches.current.values()];
        if (pts.length < 2) return;
        const [p1, p2] = pts as [Point, Point];
        const distNow = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        const c = surfacePoint((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
        const z = clampZoom(g.orig.zoom * (distNow / Math.max(1, g.dist)));
        const wx = (g.centre.x - g.orig.x) / g.orig.zoom;
        const wy = (g.centre.y - g.orig.y) / g.orig.zoom;
        deps.updateView(() => ({ zoom: z, x: c.x - wx * z, y: c.y - wy * z }));
        return;
      }
      case "pan": {
        if (dist > 6) clearTimer();
        deps.updateView((v) => ({ ...v, x: g.orig.x + dx, y: g.orig.y + dy }));
        return;
      }
      case "marquee": {
        if (dist < 3) return;
        const box = boxFrom(g.start, worldPoint(e.clientX, e.clientY));
        const hit = new Set(g.base);
        for (const item of deps.items) {
          if (isHidden(deps.index, item)) continue;
          const b =
            item.kind === "connector"
              ? connectorBox(
                  connectorGeometry(connectorData(item), (k) =>
                    attachBox(deps.index, k),
                  ),
                )
              : itemBox(item);
          if (
            intersects(box, {
              ...b,
              width: Math.max(b.width, 1),
              height: Math.max(b.height, 1),
            })
          ) {
            hit.add(item.key);
          }
        }
        deps.setSelection(hit);
        deps.setOverlay({ marquee: box });
        return;
      }
      case "move": {
        if (deps.readOnly || g.longPressed) return;
        if (!g.started) {
          if (dist < (g.touch ? 8 : 4)) return;
          startMove(g);
        }
        deps.updateItems((prev) =>
          moveItems(prev, g.origin, dx / zoom, dy / zoom),
        );
        findDrop(g, e.clientX, e.clientY);
        return;
      }
      case "resize": {
        if (!g.started) {
          if (dist < 2) return;
          g.started = true;
          deps.record();
        }
        const o = g.orig;
        const min = MIN_SIZE[o.kind] ?? MIN_SIZE.default!;
        const wdx = dx / zoom;
        const wdy = dy / zoom;
        let { x, y, width, height } = o;
        if (g.handle.includes("e")) width = Math.max(min.w, o.width + wdx);
        if (g.handle.includes("s")) height = Math.max(min.h, o.height + wdy);
        if (g.handle.includes("w")) {
          width = Math.max(min.w, o.width - wdx);
          x = o.x + o.width - width;
        }
        if (g.handle.includes("n")) {
          height = Math.max(min.h, o.height - wdy);
          y = o.y + o.height - height;
        }
        if (e.shiftKey && g.handle.length === 2 && o.height > 0) {
          // Keep the proportions.
          const ratio = o.width / o.height;
          height = width / ratio;
          if (g.handle.includes("n")) y = o.y + o.height - height;
        }
        // A height set by hand stops the card shrinking to fit its content.
        const fixed = height !== o.height;
        deps.updateItems((prev) =>
          prev.map((i) =>
            i.key === g.key
              ? {
                  ...i,
                  x,
                  y,
                  width,
                  height,
                  ...(fixed
                    ? { style: { ...i.style, fixedHeight: true } }
                    : {}),
                }
              : i,
          ),
        );
        return;
      }
      case "connect": {
        const p = worldPoint(e.clientX, e.clientY);
        const target = cardAt(p, new Set([g.fromKey]));
        if (target?.key !== g.target) {
          g.target = target?.key ?? null;
          g.anchor = undefined;
        }
        // Holding still over a card attaches to that exact point.
        clearTimer();
        if (target) {
          timer.current = window.setTimeout(() => {
            g.anchor = anchorOf(itemBox(target), p);
            navigator.vibrate?.(10);
          }, HOLD_TO_ANCHOR_MS);
        }
        const from = attachBox(deps.index, g.fromKey);
        const b =
          g.anchor && target
            ? {
                x: target.x + g.anchor.x * target.width,
                y: target.y + g.anchor.y * target.height,
              }
            : target
              ? edgePoint(
                  itemBox(target),
                  from
                    ? {
                        x: from.x + from.width / 2,
                        y: from.y + from.height / 2,
                      }
                    : p,
                )
              : p;
        deps.setOverlay({
          connect: { a: from ? edgePoint(from, b) : p, b, targetKey: g.target },
        });
        return;
      }
      case "end": {
        if (!g.started) {
          if (dist < 2) return;
          g.started = true;
          deps.record();
        }
        const p = worldPoint(e.clientX, e.clientY);
        const line = deps.index.byKey.get(g.lineKey);
        if (!line) return;
        const other =
          connectorData(line)[g.end === "from" ? "to" : "from"].itemId;
        const target = cardAt(p, new Set(other ? [other] : []));
        clearTimer();
        const setEnd = (end: ConnectorEnd) =>
          deps.updateItems((prev) =>
            prev.map((i) =>
              i.key === g.lineKey
                ? { ...i, data: { ...connectorData(i), [g.end]: end } }
                : i,
            ),
          );
        if (target) {
          setEnd({ itemId: target.key });
          timer.current = window.setTimeout(() => {
            setEnd({
              itemId: target.key,
              anchor: anchorOf(itemBox(target), p),
            });
            navigator.vibrate?.(10);
          }, HOLD_TO_ANCHOR_MS);
        } else {
          setEnd({ point: p });
        }
        deps.setOverlay({ dropBoardKey: null });
        return;
      }
      case "curve": {
        if (!g.started) {
          if (dist < 2) return;
          g.started = true;
          deps.record();
        }
        const p = worldPoint(e.clientX, e.clientY);
        deps.updateItems((prev) =>
          prev.map((i) =>
            i.key === g.lineKey
              ? { ...i, data: { ...connectorData(i), curve: p } }
              : i,
          ),
        );
        return;
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const deps = d.current;
    const wasTouch = touches.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch") {
      if (touches.current.size < 2) finish(e.pointerId);
      return;
    }
    if (wasTouch && touches.current.size > 0) return;
    const dist =
      "startX" in g
        ? Math.hypot(e.clientX - g.startX, e.clientY - g.startY)
        : 0;
    finish(e.pointerId);
    switch (g.type) {
      case "move": {
        if (g.started) {
          endMove(g, g.drop);
          return;
        }
        if (g.longPressed) return;
        if (g.collapseTo) deps.setSelection(new Set([g.collapseTo]));
        if (isDoubleTap(g.downKey, e.clientX, e.clientY)) {
          const item = deps.index.byKey.get(g.downKey);
          if (item) deps.onDoubleClickItem(item);
        }
        return;
      }
      case "pan":
      case "marquee": {
        deps.setOverlay({ marquee: null });
        const small = g.type === "pan" ? dist < 6 : dist < 3;
        if (!small) return;
        if (g.type === "pan" && !g.touch) return;
        if (!(g.type === "marquee" && g.additive)) deps.setSelection(new Set());
        if (isDoubleTap("canvas", e.clientX, e.clientY)) {
          deps.onDoubleClickCanvas(worldPoint(e.clientX, e.clientY));
        }
        return;
      }
      case "connect": {
        deps.setOverlay({ connect: null });
        if (dist < 8) return;
        const p = worldPoint(e.clientX, e.clientY);
        deps.onCreateLine(
          g.fromKey,
          g.target
            ? { itemId: g.target, ...(g.anchor ? { anchor: g.anchor } : {}) }
            : { point: p },
        );
        return;
      }
      case "curve": {
        if (
          !g.started &&
          isDoubleTap(`curve:${g.lineKey}`, e.clientX, e.clientY)
        ) {
          // Double-click the handle: straight again.
          deps.record();
          deps.updateItems((prev) =>
            prev.map((i) =>
              i.key === g.lineKey
                ? { ...i, data: { ...connectorData(i), curve: null } }
                : i,
            ),
          );
        }
        return;
      }
      default:
        return;
    }
  };

  const onPointerCancel = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.type === "move" && g.started) endMove(g, null);
    d.current.setOverlay({ marquee: null, connect: null });
    finish(e.pointerId);
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    // Long-press on touch selects; the toolbar has the actions.
    if (lastPointerType.current === "touch") return;
    const target = elementAt(e.target);
    if (target?.closest("[data-canvas-ui]")) return;
    const key =
      target?.closest<HTMLElement>("[data-canvas-item]")?.dataset.canvasItem ??
      target
        ?.closest("[data-connector-key]")
        ?.getAttribute("data-connector-key") ??
      null;
    const deps = d.current;
    if (key && !deps.selection.has(key)) deps.setSelection(new Set([key]));
    if (!key && deps.selection.size) deps.setSelection(new Set());
    deps.onContextMenu(e.clientX, e.clientY, key);
  };

  // Wheel: scroll pans, pinch (ctrlKey) or ⌘/Ctrl + scroll zooms around the
  // cursor. React's onWheel is passive, so this needs a native listener to be
  // able to stop the browser from zooming or scrolling the page.
  const zoomAt = useCallback((factor: number, px: number, py: number) => {
    d.current.updateView((v) => {
      const zoom = clampZoom(v.zoom * factor);
      const k = zoom / v.zoom;
      return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  }, []);
  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const target = elementAt(e.target);
      if (target?.closest("[data-canvas-ui]")) return;
      const scroller = target?.closest<HTMLElement>(
        "textarea,[data-canvas-scroll],.overflow-auto",
      );
      if (
        scroller &&
        !e.ctrlKey &&
        !e.metaKey &&
        scroller.scrollHeight > scroller.clientHeight
      ) {
        return; // Let long notes scroll.
      }
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const factor = Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) * 0.01);
        zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
      } else {
        d.current.updateView((v) => ({
          ...v,
          x: v.x - e.deltaX,
          y: v.y - e.deltaY,
        }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  useEffect(() => clearTimer, []);

  return {
    spaceHeld,
    setSpaceHeld,
    zoomAt,
    /** Cancels the current gesture (Escape). */
    cancel: () => {
      const g = gesture.current;
      if (!g) return false;
      if (g.type === "move" && g.started) {
        d.current.updateItems((prev) => moveItems(prev, g.origin, 0, 0));
        endMove(g, null);
      }
      d.current.setOverlay({ marquee: null, connect: null });
      gesture.current = null;
      clearTimer();
      return true;
    },
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onContextMenu,
      // Embedded players would swallow the pointer when a gesture crosses
      // them, so the surface turns them off meanwhile (see data-gesture).
      onGotPointerCapture: () => {
        if (surfaceRef.current) surfaceRef.current.dataset.gesture = "";
      },
      onLostPointerCapture: (e: React.PointerEvent) => {
        delete surfaceRef.current?.dataset.gesture;
        if (gesture.current && gesture.current.type !== "pinch") {
          onPointerCancel(e);
        }
      },
    },
  };
}
