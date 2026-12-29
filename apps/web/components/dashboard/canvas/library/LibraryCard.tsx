"use client";

import type { KeyboardEvent, PointerEvent } from "react";
import { memo, useState } from "react";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Check, Image as ImageIcon, Play } from "lucide-react";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import type { BookmarkPreview } from "../bookmarkPreview";
import type { MediaKind, Platform } from "./libraryQuery";
import { PLATFORM_STYLES, PlatformBadge, PlatformGlyph } from "./PlatformIcon";

export interface LibraryEntry {
  bookmark: ZBookmark;
  preview: BookmarkPreview;
  platform: Platform;
  media: MediaKind;
  description: string | null;
}

interface LibraryCardProps {
  entry: LibraryEntry;
  index: number;
  selected: boolean;
  /** The roving tab stop. */
  focusable: boolean;
  onCanvas: boolean;
  showDescription: boolean;
  onPointerDown: (e: PointerEvent<HTMLElement>, entry: LibraryEntry) => void;
  onActivate: (entry: LibraryEntry, index: number) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>, index: number) => void;
  onFocusIndex: (index: number) => void;
}

function Thumbnail({ entry }: { entry: LibraryEntry }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const { preview, platform, bookmark } = entry;

  if (preview.imageUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={preview.imageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
        className="block max-h-[420px] min-h-16 w-full bg-muted object-cover"
      />
    );
  }

  // Text bookmarks show their words; everything else a platform-coloured tile.
  if (bookmark.content.type === BookmarkTypes.TEXT && preview.text) {
    return (
      <div className="line-clamp-6 whitespace-pre-line bg-amber-50 p-3 text-xs leading-relaxed text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
        {preview.text}
      </div>
    );
  }
  return (
    <div
      className={cn(
        "flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 px-3",
        PLATFORM_STYLES[platform].placeholder,
      )}
    >
      <PlatformGlyph platform={platform} className="size-7 opacity-80" />
      <span className="max-w-full truncate text-[11px] font-medium opacity-80">
        {preview.subtitle ??
          (bookmark.content.type === BookmarkTypes.ASSET
            ? (bookmark.content.fileName ?? t("canvases.untitled_reference"))
            : t("canvases.untitled_reference"))}
      </span>
    </div>
  );
}

function LibraryCardImpl({
  entry,
  index,
  selected,
  focusable,
  onCanvas,
  showDescription,
  onPointerDown,
  onActivate,
  onKeyDown,
  onFocusIndex,
}: LibraryCardProps) {
  const { t } = useTranslation();
  const { bookmark, preview, platform, media, description } = entry;
  const favicon =
    bookmark.content.type === BookmarkTypes.LINK
      ? bookmark.content.favicon
      : null;
  const title = preview.title || t("canvases.untitled_reference");

  return (
    <button
      type="button"
      data-library-index={index}
      tabIndex={focusable ? 0 : -1}
      aria-pressed={selected}
      aria-label={title}
      title={t("canvases.library.drag_hint")}
      onPointerDown={(e) => onPointerDown(e, entry)}
      onClick={() => onActivate(entry, index)}
      onKeyDown={(e) => onKeyDown(e, index)}
      onFocus={() => onFocusIndex(index)}
      onContextMenu={(e) => {
        // A long press on touch starts a drag, not the system menu.
        const native = e.nativeEvent as MouseEvent & { pointerType?: string };
        if (native.pointerType === "touch") {
          e.preventDefault();
        }
      }}
      className={cn(
        "group relative mb-2.5 block w-full cursor-grab select-none overflow-hidden rounded-lg border bg-card text-left text-card-foreground",
        "shadow-sm transition-[box-shadow,transform,border-color] duration-150 ease-out motion-reduce:transition-none",
        "hover:-translate-y-px hover:shadow-md active:cursor-grabbing",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "[-webkit-touch-callout:none] [contain-intrinsic-size:auto_220px] [content-visibility:auto] [touch-action:pan-y]",
        selected && "border-primary ring-2 ring-primary",
      )}
    >
      <div className="relative">
        <Thumbnail entry={entry} />
        <div className="pointer-events-none absolute left-1.5 top-1.5 flex gap-1">
          <PlatformBadge platform={platform} favicon={favicon} />
        </div>
        {media && (
          <span className="pointer-events-none absolute right-1.5 top-1.5 flex h-5 items-center gap-1 rounded-full bg-black/60 px-1.5 text-[10px] font-medium text-white backdrop-blur-sm">
            {media === "video" ? (
              <Play className="size-3 fill-current" aria-hidden />
            ) : (
              <ImageIcon className="size-3" aria-hidden />
            )}
            {media === "video"
              ? t("canvases.library.video")
              : t("canvases.library.image")}
          </span>
        )}
        {onCanvas && (
          <span className="pointer-events-none absolute bottom-1.5 right-1.5 flex h-5 items-center gap-1 rounded-full bg-background/90 px-1.5 text-[10px] font-medium text-foreground shadow-sm">
            <Check className="size-3" aria-hidden />
            {t("canvases.on_canvas")}
          </span>
        )}
      </div>
      <div className="px-2.5 py-2">
        <div className="line-clamp-2 text-[13px] font-medium leading-snug">
          {title}
        </div>
        {preview.subtitle && (
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {preview.subtitle}
          </div>
        )}
        {showDescription && description && (
          <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">
            {description}
          </p>
        )}
      </div>
    </button>
  );
}

export const LibraryCard = memo(LibraryCardImpl);
