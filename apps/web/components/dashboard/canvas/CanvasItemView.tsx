"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { ExternalLink, GripHorizontal, Maximize2, X } from "lucide-react";

import type { BookmarkPreview } from "./bookmarkPreview";

export interface CanvasItem {
  // Client-side identity for React and interactions: the server id for
  // loaded items, a client id for items added here (the save queue maps it to
  // the server id once saved).
  key: string;
  bookmarkId: string | null;
  kind: "bookmark" | "note";
  x: number;
  y: number;
  width: number;
  height: number;
  content: string;
}

export type ItemPointerAction = "select" | "move" | "resize";

const toolButton =
  "flex size-7 items-center justify-center rounded-md bg-background/90 text-foreground shadow-sm backdrop-blur hover:bg-accent";

export default function CanvasItemView({
  item,
  selected,
  autoFocus,
  preview,
  previewMissing,
  onPointerAction,
  onContentChange,
  onRemove,
}: {
  item: CanvasItem;
  selected: boolean;
  autoFocus?: boolean;
  preview: BookmarkPreview | undefined;
  previewMissing: boolean;
  onPointerAction: (e: React.PointerEvent, action: ItemPointerAction) => void;
  onContentChange: (content: string) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const isNote = item.kind === "note";
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Focus a new note so typing goes into it, not to page shortcuts like
  // Backspace (which removes the selected item). Don't scroll the canvas.
  useEffect(() => {
    if (autoFocus) textareaRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  return (
    <div
      data-canvas-item
      className={cn(
        "group absolute flex flex-col overflow-hidden rounded-xl shadow-md ring-1 ring-black/5 transition-shadow hover:shadow-xl dark:ring-white/10",
        isNote ? "bg-amber-100 dark:bg-amber-950" : "bg-card",
        selected && "shadow-xl ring-2 ring-primary dark:ring-primary",
      )}
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        height: item.height,
      }}
      onPointerDown={(e) => {
        // Controls inside the item keep their own behaviour.
        if ((e.target as HTMLElement).closest("a,button,textarea")) return;
        onPointerAction(e, "move");
      }}
    >
      {isNote ? (
        <>
          <div
            title={t("canvases.move")}
            className="flex h-6 shrink-0 cursor-grab items-center justify-center text-amber-900/40 active:cursor-grabbing dark:text-amber-100/40"
          >
            <GripHorizontal className="size-4" />
          </div>
          <textarea
            ref={textareaRef}
            aria-label={t("common.note")}
            className="min-h-0 w-full flex-1 resize-none bg-transparent px-4 pb-4 text-sm leading-relaxed text-stone-900 outline-none placeholder:text-stone-900/40 dark:text-amber-50 dark:placeholder:text-amber-50/40"
            value={item.content}
            maxLength={20000}
            placeholder={t("canvases.write_note")}
            onPointerDown={(e) => onPointerAction(e, "select")}
            onChange={(e) => onContentChange(e.target.value)}
          />
        </>
      ) : (
        <div className="flex size-full cursor-grab flex-col active:cursor-grabbing">
          {preview?.imageUrl ? (
            <div className="min-h-0 flex-1 bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="size-full object-cover"
                src={preview.imageUrl}
                alt=""
                draggable={false}
              />
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-hidden bg-muted/60 p-4 text-sm text-muted-foreground">
              {preview?.text && (
                <p className="line-clamp-[12] whitespace-pre-line">
                  {preview.text}
                </p>
              )}
            </div>
          )}
          <div className="shrink-0 px-3 py-2">
            <div className="truncate text-sm font-medium">
              {previewMissing
                ? t("canvases.untitled_reference")
                : preview?.title || t("canvases.untitled_reference")}
            </div>
            {preview?.subtitle && (
              <div className="truncate text-xs text-muted-foreground">
                {preview.subtitle}
              </div>
            )}
          </div>
        </div>
      )}

      <div
        className={cn(
          "absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100",
          selected && "opacity-100",
        )}
      >
        {!isNote && item.bookmarkId && (
          <>
            <Link
              href={`/dashboard/preview/${item.bookmarkId}`}
              title={t("canvases.open_reference")}
              aria-label={t("canvases.open_reference")}
              className={toolButton}
            >
              <Maximize2 className="size-3.5" />
            </Link>
            {preview?.sourceUrl && (
              <a
                href={preview.sourceUrl}
                target="_blank"
                rel="noreferrer"
                title={t("canvases.open_source")}
                aria-label={t("canvases.open_source")}
                className={toolButton}
              >
                <ExternalLink className="size-3.5" />
              </a>
            )}
          </>
        )}
        <button
          type="button"
          title={t("canvases.remove_from_canvas")}
          aria-label={t("canvases.remove_from_canvas")}
          className={toolButton}
          onClick={onRemove}
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div
        title={t("canvases.resize")}
        className={cn(
          "absolute bottom-0 right-0 size-5 cursor-se-resize opacity-0 transition-opacity group-hover:opacity-100",
          selected && "opacity-100",
        )}
        onPointerDown={(e) => {
          e.stopPropagation();
          onPointerAction(e, "resize");
        }}
      >
        <svg
          viewBox="0 0 10 10"
          className="absolute bottom-1 right-1 size-2.5 text-muted-foreground"
        >
          <path
            d="M9 1L1 9M9 5L5 9"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
}
