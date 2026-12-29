"use client";

import { useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  ArrowRight,
  BringToFront,
  Columns3,
  Copy,
  FileText,
  Image,
  LayoutDashboard,
  Link2,
  ListTodo,
  Lock,
  LockOpen,
  Minus,
  Palette,
  PencilLine,
  RotateCw,
  SendToBack,
  Spline,
  StickyNote,
  Table,
  Trash2,
  Type,
  Upload,
  X,
} from "lucide-react";

import type { LayerMove } from "./canvasItemOps";
import type { CanvasItem, CardStyle } from "./canvasTypes";
import { CARD_COLORS, colorSwatch } from "./canvasColors";
import { connectorData } from "./canvasTypes";

export const CANVAS_TOOLS = [
  { id: "note", icon: StickyNote, label: "canvases.tools.note" },
  { id: "link", icon: Link2, label: "canvases.tools.link" },
  { id: "todo", icon: ListTodo, label: "canvases.tools.todo" },
  { id: "column", icon: Columns3, label: "canvases.tools.column" },
  { id: "board", icon: LayoutDashboard, label: "canvases.tools.board" },
  { id: "line", icon: Spline, label: "canvases.tools.line" },
  { id: "sketch", icon: PencilLine, label: "canvases.tools.sketch" },
  { id: "document", icon: FileText, label: "canvases.tools.document" },
  { id: "table", icon: Table, label: "canvases.tools.table" },
  { id: "upload", icon: Upload, label: "canvases.tools.upload" },
] as const;

export type CanvasToolId = (typeof CANVAS_TOOLS)[number]["id"];

export type SelectionAction =
  | { type: "color"; color: string }
  | { type: "hide"; field: keyof NonNullable<CardStyle["hide"]> }
  | { type: "line"; patch: Record<string, unknown> }
  | { type: "layer"; move: LayerMove }
  | { type: "lock" }
  | { type: "group" }
  | { type: "duplicate" }
  | { type: "rotate" }
  | { type: "delete" }
  | { type: "deselect" };

const btn =
  "flex size-9 shrink-0 items-center justify-center rounded-lg text-foreground/80 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

/**
 * The creation toolbar (vertical on the left; a bottom bar on phones). Click
 * a tool to add it near the middle of the view, or drag it onto the canvas.
 * With a selection, it shows the selection's actions instead.
 */
export default function CanvasToolbar({
  tools,
  disabled,
  selection,
  onCreate,
  onAction,
  isOverCanvas,
}: {
  tools: readonly CanvasToolId[];
  disabled: boolean;
  selection: CanvasItem[];
  /** `at` is the drop point (viewport coordinates), or null for a click. */
  onCreate: (tool: CanvasToolId, at: { x: number; y: number } | null) => void;
  onAction: (action: SelectionAction) => void;
  isOverCanvas: (x: number, y: number) => boolean;
}) {
  const { t } = useTranslation();
  const [ghost, setGhost] = useState<{
    tool: (typeof CANVAS_TOOLS)[number];
    x: number;
    y: number;
    over: boolean;
  } | null>(null);
  const drag = useRef<{
    tool: (typeof CANVAS_TOOLS)[number];
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);

  const shell = cn(
    "absolute z-20 flex gap-1 rounded-2xl border bg-background/95 p-1 shadow-lg backdrop-blur",
    // A bottom bar on phones (clear of the library button on the right), a
    // vertical bar on the left otherwise.
    "bottom-2 left-2 right-28 overflow-x-auto [scrollbar-width:none] sm:bottom-auto sm:left-3 sm:right-auto sm:top-1/2 sm:-translate-y-1/2 sm:flex-col sm:overflow-visible",
    "motion-safe:duration-150 motion-safe:animate-in motion-safe:fade-in",
  );

  if (selection.length) {
    return (
      <div
        data-canvas-ui
        className={shell}
        role="toolbar"
        aria-label={t("canvases.selection_actions")}
      >
        <SelectionActions selection={selection} onAction={onAction} />
      </div>
    );
  }

  return (
    <>
      <div
        data-canvas-ui
        className={shell}
        role="toolbar"
        aria-label={t("canvases.tools.label")}
      >
        {CANVAS_TOOLS.filter((tool) => tools.includes(tool.id)).map((tool) => {
          const Icon = tool.icon;
          return (
            <button
              key={tool.id}
              type="button"
              className={cn(btn, "touch-none")}
              disabled={disabled}
              title={t(tool.label)}
              aria-label={t(tool.label)}
              data-tool={tool.id}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = {
                  tool,
                  startX: e.clientX,
                  startY: e.clientY,
                  dragging: false,
                };
              }}
              onPointerMove={(e) => {
                const g = drag.current;
                if (!g) return;
                if (
                  !g.dragging &&
                  Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 5
                ) {
                  return;
                }
                g.dragging = true;
                setGhost({
                  tool,
                  x: e.clientX,
                  y: e.clientY,
                  over: isOverCanvas(e.clientX, e.clientY),
                });
              }}
              onPointerUp={(e) => {
                const g = drag.current;
                drag.current = null;
                setGhost(null);
                if (!g) return;
                if (!g.dragging) onCreate(tool.id, null);
                else if (isOverCanvas(e.clientX, e.clientY)) {
                  onCreate(tool.id, { x: e.clientX, y: e.clientY });
                }
              }}
              onPointerCancel={() => {
                drag.current = null;
                setGhost(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && drag.current) {
                  drag.current = null;
                  setGhost(null);
                }
              }}
            >
              <Icon className="size-[18px]" />
            </button>
          );
        })}
      </div>
      {ghost && (
        <div
          className={cn(
            "pointer-events-none fixed z-50 flex size-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-xl border bg-background shadow-2xl",
            "motion-safe:rotate-3 motion-safe:scale-105",
            ghost.over ? "border-primary text-primary" : "opacity-70",
          )}
          style={{ left: ghost.x, top: ghost.y }}
        >
          <ghost.tool.icon className="size-5" />
        </div>
      )}
    </>
  );
}

function SelectionActions({
  selection,
  onAction,
}: {
  selection: CanvasItem[];
  onAction: (action: SelectionAction) => void;
}) {
  const { t } = useTranslation();
  const cards = selection.filter((i) => i.kind !== "connector");
  const lines = selection.filter((i) => i.kind === "connector");
  const bookmarks = selection.filter((i) => i.kind === "bookmark");
  const allLocked = selection.every((i) => i.style?.locked);
  const groupable = cards.some((i) => i.kind !== "column" && !i.parentItemId);
  const line = lines[0] ? connectorData(lines[0]) : null;
  const sep = (
    <div className="mx-1 h-px w-6 shrink-0 self-center bg-border max-sm:h-6 max-sm:w-px" />
  );

  return (
    <>
      <span className="flex h-9 shrink-0 items-center justify-center px-1 text-xs tabular-nums text-muted-foreground">
        {selection.length}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={btn}
            title={t("canvases.actions.color")}
            aria-label={t("canvases.actions.color")}
          >
            <Palette className="size-[18px]" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="right"
          className="grid grid-cols-5 gap-1 p-2"
        >
          {CARD_COLORS.map((c) => (
            <DropdownMenuItem
              key={c}
              className="size-7 justify-center rounded-full p-0"
              aria-label={t(`canvases.colors.${c}`)}
              title={t(`canvases.colors.${c}`)}
              onSelect={() => onAction({ type: "color", color: c })}
            >
              <span
                className="size-5 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                style={{
                  background:
                    c === "default" ? "hsl(var(--card))" : colorSwatch[c],
                }}
              />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {bookmarks.length > 0 && (
        <>
          <button
            type="button"
            className={cn(
              btn,
              bookmarks.every((b) => b.style?.hide?.image) &&
                "text-muted-foreground line-through",
            )}
            title={t("canvases.actions.toggle_image")}
            aria-label={t("canvases.actions.toggle_image")}
            aria-pressed={!bookmarks.every((b) => b.style?.hide?.image)}
            onClick={() => onAction({ type: "hide", field: "image" })}
          >
            <Image className="size-[18px]" />
          </button>
          <button
            type="button"
            className={btn}
            title={t("canvases.actions.toggle_title")}
            aria-label={t("canvases.actions.toggle_title")}
            aria-pressed={!bookmarks.every((b) => b.style?.hide?.title)}
            onClick={() => onAction({ type: "hide", field: "title" })}
          >
            <Type className="size-[18px]" />
          </button>
          <button
            type="button"
            className={btn}
            title={t("canvases.actions.toggle_url")}
            aria-label={t("canvases.actions.toggle_url")}
            aria-pressed={!bookmarks.every((b) => b.style?.hide?.url)}
            onClick={() => onAction({ type: "hide", field: "url" })}
          >
            <Link2 className="size-[18px]" />
          </button>
          <button
            type="button"
            className={btn}
            title={t("canvases.actions.rotate")}
            aria-label={t("canvases.actions.rotate")}
            onClick={() => onAction({ type: "rotate" })}
          >
            <RotateCw className="size-[18px]" />
          </button>
        </>
      )}

      {line && (
        <>
          <button
            type="button"
            className={cn(btn, line.arrowStart && "bg-accent")}
            title={t("canvases.actions.arrow_start")}
            aria-label={t("canvases.actions.arrow_start")}
            aria-pressed={!!line.arrowStart}
            onClick={() =>
              onAction({
                type: "line",
                patch: { arrowStart: !line.arrowStart },
              })
            }
          >
            <ArrowLeft className="size-[18px]" />
          </button>
          <button
            type="button"
            className={cn(btn, line.arrowEnd !== false && "bg-accent")}
            title={t("canvases.actions.arrow_end")}
            aria-label={t("canvases.actions.arrow_end")}
            aria-pressed={line.arrowEnd !== false}
            onClick={() =>
              onAction({
                type: "line",
                patch: { arrowEnd: line.arrowEnd === false },
              })
            }
          >
            <ArrowRight className="size-[18px]" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={btn}
                title={t("canvases.actions.weight")}
                aria-label={t("canvases.actions.weight")}
              >
                <Minus
                  className="size-[18px]"
                  strokeWidth={(line.weight ?? 2) + 1}
                />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right">
              {[1, 2, 4, 6].map((w) => (
                <DropdownMenuItem
                  key={w}
                  onSelect={() =>
                    onAction({ type: "line", patch: { weight: w } })
                  }
                >
                  <span
                    className="block w-16 rounded bg-foreground"
                    style={{ height: w }}
                  />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}

      {sep}
      <button
        type="button"
        className={btn}
        title={t("canvases.actions.bring_to_front")}
        aria-label={t("canvases.actions.bring_to_front")}
        onClick={() => onAction({ type: "layer", move: "front" })}
      >
        <BringToFront className="size-[18px]" />
      </button>
      <button
        type="button"
        className={btn}
        title={t("canvases.actions.send_to_back")}
        aria-label={t("canvases.actions.send_to_back")}
        onClick={() => onAction({ type: "layer", move: "back" })}
      >
        <SendToBack className="size-[18px]" />
      </button>
      <button
        type="button"
        className={btn}
        title={
          allLocked ? t("canvases.actions.unlock") : t("canvases.actions.lock")
        }
        aria-label={
          allLocked ? t("canvases.actions.unlock") : t("canvases.actions.lock")
        }
        aria-pressed={allLocked}
        onClick={() => onAction({ type: "lock" })}
      >
        {allLocked ? (
          <LockOpen className="size-[18px]" />
        ) : (
          <Lock className="size-[18px]" />
        )}
      </button>
      {groupable && (
        <button
          type="button"
          className={btn}
          title={t("canvases.actions.group_into_column")}
          aria-label={t("canvases.actions.group_into_column")}
          onClick={() => onAction({ type: "group" })}
        >
          <Columns3 className="size-[18px]" />
        </button>
      )}
      <button
        type="button"
        className={btn}
        title={t("canvases.actions.duplicate")}
        aria-label={t("canvases.actions.duplicate")}
        onClick={() => onAction({ type: "duplicate" })}
      >
        <Copy className="size-[18px]" />
      </button>
      <button
        type="button"
        className={cn(btn, "text-destructive hover:text-destructive")}
        title={t("actions.delete")}
        aria-label={t("actions.delete")}
        onClick={() => onAction({ type: "delete" })}
      >
        <Trash2 className="size-[18px]" />
      </button>
      {sep}
      <button
        type="button"
        className={btn}
        title={t("canvases.actions.deselect")}
        aria-label={t("canvases.actions.deselect")}
        onClick={() => onAction({ type: "deselect" })}
      >
        <X className="size-[18px]" />
      </button>
    </>
  );
}
