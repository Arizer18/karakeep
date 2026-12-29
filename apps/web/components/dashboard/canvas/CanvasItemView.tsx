"use client";

import { memo } from "react";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Lock } from "lucide-react";

import type { CardBodyProps } from "./canvasCardBodies";
import type { CanvasItem, CardStyle } from "./canvasTypes";
import { cardBodies, paintsOwnBackground } from "./canvasCardBodies";
import { cardBackground } from "./canvasColors";

export type { CanvasItem } from "./canvasTypes";

export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const ALL_HANDLES: ResizeHandle[] = [
  "n",
  "s",
  "e",
  "w",
  "ne",
  "nw",
  "se",
  "sw",
];

const handlePos: Record<ResizeHandle, string> = {
  n: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize",
  s: "left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize",
  e: "right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
  w: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
  ne: "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize",
  nw: "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize",
  se: "right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize",
  sw: "left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize",
};

export interface CardPatch {
  data?: Record<string, unknown>;
  content?: string;
  style?: Partial<CardStyle>;
}

/**
 * A card's frame: position, selection, resize handles and the line handle.
 * Pointer gestures are handled by the workspace through the data attributes
 * (`data-canvas-item`, `data-handle`, `data-connector-handle`); the body
 * draws the content.
 */
function CanvasItemView({
  item,
  selected,
  editing,
  lifted,
  dropTarget,
  inColumn,
  showLineHandle,
  childCount,
  zoom = 1,
  readOnly,
  onChange,
  onExitEdit,
  onRequestHeight,
}: {
  item: CanvasItem;
  selected: boolean;
  editing: boolean;
  /** Being dragged. */
  lifted?: boolean;
  /** Highlighted as where a drop goes (board cards). */
  dropTarget?: boolean;
  inColumn?: boolean;
  showLineHandle?: boolean;
  childCount?: number;
  zoom?: number;
  readOnly?: boolean;
  onChange: (key: string, patch: CardPatch) => void;
  onExitEdit: () => void;
  onRequestHeight?: (key: string, h: number) => void;
}) {
  const { t } = useTranslation();
  if (item.kind === "connector") return null;
  const style = item.style ?? {};
  const Body: React.ComponentType<CardBodyProps> = cardBodies[item.kind].Body;
  const isColumn = item.kind === "column";
  const handles: ResizeHandle[] = isColumn
    ? ["e", "w"]
    : inColumn
      ? ["s"]
      : ALL_HANDLES;
  // Handles keep their size on screen whatever the zoom.
  const px = (n: number) => n / zoom;

  return (
    <div
      data-canvas-item={item.key}
      data-kind={item.kind}
      className={cn(
        "group absolute",
        "motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out",
        lifted && "z-10 motion-safe:scale-[1.03]",
      )}
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        height: item.height,
        rotate: style.rotation ? `${style.rotation}deg` : undefined,
      }}
    >
      <div
        className={cn(
          "flex size-full flex-col overflow-hidden rounded-xl ring-1 ring-black/5 dark:ring-white/10",
          "motion-safe:transition-[box-shadow] motion-safe:duration-150",
          !paintsOwnBackground(item.kind) &&
            cardBackground(item.kind, style.color),
          isColumn ? "shadow-sm" : "shadow-md hover:shadow-lg",
          lifted && "shadow-2xl",
          selected && "ring-2 ring-primary dark:ring-primary",
          dropTarget && "ring-4 ring-primary/60 dark:ring-primary/60",
          !editing && "cursor-grab active:cursor-grabbing",
        )}
      >
        <Body
          item={{
            id: item.key,
            kind: item.kind,
            content: item.content,
            width: item.width,
            height: item.height,
            bookmarkId: item.bookmarkId,
            ...(isColumn ? { childCount } : {}),
          }}
          data={item.data ?? {}}
          style={style}
          editing={editing}
          readOnly={readOnly}
          onChange={(patch) => onChange(item.key, patch)}
          onRequestHeight={
            onRequestHeight && cardBodies[item.kind].autoHeight
              ? (h) => onRequestHeight(item.key, h)
              : undefined
          }
          onExitEdit={onExitEdit}
        />
      </div>

      {style.locked && (
        <div
          className="pointer-events-none absolute -left-2 -top-2 flex size-5 items-center justify-center rounded-full bg-background text-muted-foreground shadow ring-1 ring-border"
          title={t("canvases.locked")}
        >
          <Lock className="size-3" />
        </div>
      )}

      {selected &&
        !style.locked &&
        !readOnly &&
        handles.map((h) => (
          <div
            key={h}
            data-handle={h}
            title={t("canvases.resize")}
            className={cn(
              "absolute touch-none rounded-full border-primary bg-background shadow-sm",
              handlePos[h],
            )}
            style={{ width: px(12), height: px(12), borderWidth: px(2) }}
          />
        ))}

      {showLineHandle && !readOnly && (
        <div
          data-connector-handle={item.key}
          title={t("canvases.drag_to_connect")}
          className="absolute flex cursor-crosshair touch-none items-center justify-center rounded-full bg-primary text-primary-foreground shadow"
          style={{
            right: px(-26),
            top: px(-26),
            width: px(20),
            height: px(20),
          }}
        >
          <svg viewBox="0 0 16 16" className="size-[70%]">
            <path
              d="M3 13L13 3M13 3H7M13 3V9"
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
        </div>
      )}
    </div>
  );
}

export default memo(CanvasItemView);
