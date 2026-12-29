"use client";

import type { KeyboardEvent, PointerEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import {
  ExternalLink,
  Library,
  Loader2,
  PanelRightClose,
  Plus,
  Search,
  X,
} from "lucide-react";
import Masonry from "react-masonry-css";

import type { LibraryDragPayload } from "../canvasDnd";
import type { LibraryEntry } from "./LibraryCard";
import type { LibraryFilters as Filters } from "./libraryQuery";
import { getBookmarkPreview } from "../bookmarkPreview";
import { useCanvasDnd } from "../canvasDnd";
import { LibraryCard } from "./LibraryCard";
import { KindChips, SecondaryFilters } from "./LibraryFilters";
import {
  DEFAULT_LIBRARY_FILTERS,
  getBookmarkPlatform,
  getMediaKind,
} from "./libraryQuery";
import { PlatformBadge } from "./PlatformIcon";
import { useLibraryBookmarks } from "./useLibraryBookmarks";
import { useLibraryDrag } from "./useLibraryDrag";
import {
  clampLibraryWidth,
  LIBRARY_DEFAULT_WIDTH,
  useLibraryPrefs,
} from "./useLibraryPrefs";

const SEARCH_DEBOUNCE_MS = 250;
const MIN_COLUMN_WIDTH = 150;
const MAX_COLUMNS = 4;
const GRID_PADDING = 12;
/** Matches the grid's `pl-2.5` / `-ml-2.5` gutters. */
const GUTTER = 10;
const NARROW_QUERY = "(max-width: 639px)";

export interface BookmarkLibraryPanelProps {
  /** Controlled open state. Omit both to let the panel remember it itself. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Bookmarks already on the canvas get an "On canvas" mark. */
  onCanvasBookmarkIds?: ReadonlySet<string>;
  /** Hide the built-in floating "Library" button shown while closed. */
  hideToggle?: boolean;
  className?: string;
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function isEditingText(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.closest("input, textarea, select, [contenteditable='true']") !== null
  );
}

function toPayload(entry: LibraryEntry): LibraryDragPayload {
  return {
    kind: "bookmark",
    bookmarkId: entry.bookmark.id,
    preview: {
      title: entry.preview.title,
      imageUrl: entry.preview.imageUrl,
      subtitle: entry.preview.subtitle,
    },
  };
}

function describe(entry: LibraryEntry["bookmark"]) {
  const c = entry.content;
  const text = (c.type === "link" ? c.description : null) ?? entry.summary;
  return text?.trim() || null;
}

/**
 * The bookmark library docked to the right of the canvas: search, filters
 * and an image-first grid whose cards drag onto the canvas through
 * `useCanvasDnd`. On narrow screens it is a bottom sheet.
 */
export default function BookmarkLibraryPanel({
  open: openProp,
  onOpenChange,
  onCanvasBookmarkIds,
  hideToggle = false,
  className,
}: BookmarkLibraryPanelProps) {
  const { t } = useTranslation();
  const { prefs, loaded, update: updatePrefs } = useLibraryPrefs();
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : prefs.open;
  const setOpen = useCallback(
    (next: boolean) => {
      if (!controlled) updatePrefs({ open: next });
      onOpenChange?.(next);
    },
    [controlled, onOpenChange, updatePrefs],
  );

  const narrow = useMediaQuery(NARROW_QUERY);
  const dragging = useCanvasDnd((s) => s.payload !== null);
  const dropTarget = useCanvasDnd((s) => s.target);

  // ---- open / close animation: the docked column keeps its width until the
  // panel has slid out, so the canvas only resizes once per toggle.
  const [closing, setClosing] = useState(false);
  const [prev, setPrev] = useState({ open, loaded });
  if (prev.open !== open || prev.loaded !== loaded) {
    setPrev({ open, loaded });
    // Applying the stored state right after mount isn't a close to animate.
    setClosing(
      !open &&
        prev.open &&
        prev.loaded &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
  }

  // ---- width: the stored width, or the live one while dragging the handle.
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const width = dragWidth ?? prefs.width;
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const onResizeDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { startX: e.clientX, startWidth: width };
    setDragWidth(width);
  };
  const onResizeMove = (e: PointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current;
    if (!r) return;
    setDragWidth(
      clampLibraryWidth(r.startWidth + r.startX - e.clientX, window.innerWidth),
    );
  };
  const onResizeUp = () => {
    if (!resizeRef.current) return;
    resizeRef.current = null;
    if (dragWidth !== null) updatePrefs({ width: dragWidth });
    setDragWidth(null);
  };
  const setAndSaveWidth = (w: number) =>
    updatePrefs({ width: clampLibraryWidth(w, window.innerWidth) });
  const resizing = dragWidth !== null;

  // ---- filters
  const [filters, setFilters] = useState<Filters>(DEFAULT_LIBRARY_FILTERS);
  const [searchInput, setSearchInput] = useState("");
  useEffect(() => {
    const id = window.setTimeout(
      () =>
        setFilters((f) =>
          f.text === searchInput ? f : { ...f, text: searchInput },
        ),
      SEARCH_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(id);
  }, [searchInput]);
  const patchFilters = useCallback(
    (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch })),
    [],
  );
  const filtersActive =
    filters.text.trim() !== "" ||
    filters.kind !== "all" ||
    filters.tag !== null ||
    filters.list !== null;
  const clearFilters = () => {
    setSearchInput("");
    setFilters((f) => ({ ...DEFAULT_LIBRARY_FILTERS, sort: f.sort }));
  };

  // ---- search shortcut: "/" or ⌘⇧F / Ctrl+Shift+F, unless typing somewhere.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || isEditingText(e.target)) return;
      const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey;
      const find =
        (e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f";
      if (!slash && !find) return;
      e.preventDefault();
      if (!open) setOpen(true);
      // After the panel becomes visible.
      requestAnimationFrame(() => searchRef.current?.focus());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  // ---- data
  const query = useLibraryBookmarks(filters, open || closing);
  const entries = useMemo<LibraryEntry[]>(
    () =>
      query.bookmarks.map((bookmark) => ({
        bookmark,
        preview: getBookmarkPreview(bookmark),
        platform: getBookmarkPlatform(bookmark),
        media: getMediaKind(bookmark),
        description: describe(bookmark),
      })),
    [query.bookmarks],
  );

  // ---- grid layout
  const scrollRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(2);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width - GRID_PADDING * 2;
      setColumns(
        Math.min(
          MAX_COLUMNS,
          Math.max(1, Math.floor((w + GUTTER) / (MIN_COLUMN_WIDTH + GUTTER))),
        ),
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- infinite scroll: keep loading while the end of the list is near,
  // including when a client-side filter left a page short.
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [nearEnd, setNearEnd] = useState(false);
  useEffect(() => {
    const el = sentinelRef.current;
    const root = scrollRef.current;
    if (!el || !root) return;
    const io = new IntersectionObserver(
      ([entry]) => setNearEnd(entry.isIntersecting),
      { root, rootMargin: "0px 0px 800px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isError } = query;
  useEffect(() => {
    if (nearEnd && hasNextPage && !isFetchingNextPage && !isError) {
      void fetchNextPage();
    }
  }, [
    nearEnd,
    hasNextPage,
    isFetchingNextPage,
    isError,
    fetchNextPage,
    entries.length,
  ]);

  // ---- selection + keyboard navigation
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const selected = entries.find((e) => e.bookmark.id === selectedId) ?? null;
  const drag = useLibraryDrag();
  const { shouldIgnoreClick, onPointerDown: dragPointerDown } = drag;

  const layoutRef = useRef({ columns, count: entries.length });
  layoutRef.current = { columns, count: entries.length };

  const focusCard = useCallback((index: number) => {
    scrollRef.current
      ?.querySelector<HTMLElement>(`[data-library-index="${index}"]`)
      ?.focus();
  }, []);
  const onCardKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>, index: number) => {
      const { columns: cols, count } = layoutRef.current;
      // Cards fill the columns left to right, row by row.
      const next: Record<string, number> = {
        ArrowRight: index + 1,
        ArrowLeft: index - 1,
        ArrowDown: index + cols,
        ArrowUp: index - cols,
        Home: 0,
        End: count - 1,
      };
      if (e.key === "Escape") {
        setSelectedId(null);
        return;
      }
      const target = next[e.key];
      if (target === undefined) return;
      e.preventDefault();
      if (target >= 0 && target < count) focusCard(target);
    },
    [focusCard],
  );
  const onCardActivate = useCallback(
    (entry: LibraryEntry) => {
      if (shouldIgnoreClick()) return;
      setSelectedId((id) =>
        id === entry.bookmark.id ? null : entry.bookmark.id,
      );
    },
    [shouldIgnoreClick],
  );
  const onCardPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>, entry: LibraryEntry) =>
      dragPointerDown(e, toPayload(entry)),
    [dragPointerDown],
  );

  const addToCanvas = (entry: LibraryEntry) => {
    const target = useCanvasDnd.getState().target;
    if (!target) return;
    const r = target.element.getBoundingClientRect();
    target.onDrop(toPayload(entry), r.left + r.width / 2, r.top + r.height / 2);
    if (narrow) setOpen(false);
  };

  // Hidden until the stored state is known, so a closed panel never flashes.
  const visible = loaded && (open || closing);
  const docked = !narrow && visible;

  return (
    <>
      <div
        className={cn("relative h-full shrink-0", className)}
        style={{ width: docked ? width : 0, maxWidth: "60vw" }}
      >
        {!open && !hideToggle && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpen(true)}
            className={cn(
              "z-30 gap-1.5 shadow-md",
              narrow
                ? "fixed bottom-4 right-4 h-11 rounded-full px-4"
                : "absolute right-3 top-3",
            )}
            aria-label={t("canvases.library.open")}
          >
            <Library className="size-4" aria-hidden />
            {t("canvases.library.title")}
          </Button>
        )}

        {narrow && open && !dragging && (
          <div
            className="fixed inset-0 z-40 bg-black/30 animate-in fade-in-0"
            onClick={() => setOpen(false)}
            aria-hidden
          />
        )}

        <aside
          aria-label={t("canvases.library.title")}
          aria-hidden={!open}
          inert={!open}
          onTransitionEnd={(e) => {
            if (
              e.target === e.currentTarget &&
              e.propertyName === "transform"
            ) {
              setClosing(false);
            }
          }}
          style={narrow ? undefined : { width, maxWidth: "60vw" }}
          className={cn(
            "flex flex-col overflow-hidden bg-background",
            "transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none",
            narrow
              ? "fixed inset-x-0 bottom-0 z-50 h-[85dvh] rounded-t-2xl border-t shadow-2xl"
              : "absolute inset-y-0 right-0 border-l",
            !visible && "invisible",
            narrow
              ? open
                ? dragging
                  ? "translate-y-[calc(100%-3.5rem)] opacity-70"
                  : "translate-y-0"
                : "translate-y-full"
              : open
                ? "translate-x-0"
                : "translate-x-full",
          )}
        >
          {!narrow && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t("canvases.library.resize")}
              title={t("canvases.library.resize")}
              aria-valuenow={width}
              tabIndex={0}
              onPointerDown={onResizeDown}
              onPointerMove={onResizeMove}
              onPointerUp={onResizeUp}
              onPointerCancel={onResizeUp}
              onDoubleClick={() => setAndSaveWidth(LIBRARY_DEFAULT_WIDTH)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") setAndSaveWidth(width + 16);
                else if (e.key === "ArrowRight") setAndSaveWidth(width - 16);
                else return;
                e.preventDefault();
              }}
              className={cn(
                "group absolute inset-y-0 left-0 z-10 w-2 -translate-x-1/2 cursor-col-resize touch-none focus-visible:outline-none",
              )}
            >
              <div
                className={cn(
                  "mx-auto h-full w-0.5 bg-transparent transition-colors group-hover:bg-primary/40 group-focus-visible:bg-primary",
                  resizing && "bg-primary",
                )}
              />
            </div>
          )}

          {narrow && (
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t("canvases.library.close")}
              className="flex h-5 shrink-0 items-center justify-center"
            >
              <span className="h-1 w-10 rounded-full bg-muted-foreground/30" />
            </button>
          )}

          <div className="flex shrink-0 flex-col gap-2 border-b px-3 pb-2.5 pt-2.5">
            <div className="flex items-center gap-2">
              <Library className="size-4 text-muted-foreground" aria-hidden />
              <h2 className="flex-1 text-sm font-semibold">
                {t("canvases.library.title")}
              </h2>
              {(query.isRefreshing || isFetchingNextPage) && (
                <Loader2
                  className="size-4 animate-spin text-muted-foreground"
                  aria-label={t("canvases.library.loading")}
                />
              )}
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() => setOpen(false)}
                aria-label={t("canvases.library.close")}
                title={t("canvases.library.close")}
              >
                {narrow ? (
                  <X className="size-4" aria-hidden />
                ) : (
                  <PanelRightClose className="size-4" aria-hidden />
                )}
              </Button>
            </div>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                ref={searchRef}
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    if (searchInput) setSearchInput("");
                    else e.currentTarget.blur();
                  } else if (e.key === "ArrowDown" && entries.length) {
                    e.preventDefault();
                    focusCard(0);
                  }
                }}
                placeholder={t("canvases.library.search_placeholder")}
                aria-label={t("canvases.library.search_placeholder")}
                className="h-9 w-full rounded-md border bg-background pl-8 pr-8 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:text-sm [&::-webkit-search-cancel-button]:hidden"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    searchRef.current?.focus();
                  }}
                  aria-label={t("canvases.library.clear_search")}
                  className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-accent"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              )}
            </div>
            <KindChips
              value={filters.kind}
              onChange={(kind) => patchFilters({ kind })}
            />
            <SecondaryFilters
              filters={filters}
              onChange={patchFilters}
              showDescriptions={prefs.showDescriptions}
              onShowDescriptionsChange={(showDescriptions) =>
                updatePrefs({ showDescriptions })
              }
            />
          </div>

          <div
            ref={scrollRef}
            className={cn(
              "min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain",
              query.isRefreshing && "opacity-60 transition-opacity",
            )}
            style={{ padding: GRID_PADDING }}
          >
            {query.isPending ? (
              <Masonry
                breakpointCols={columns}
                className="-ml-2.5 flex w-auto"
                columnClassName="bg-clip-padding"
              >
                {[180, 120, 220, 150, 200, 130].map((h, i) => (
                  <div key={i} className="pl-2.5">
                    <Skeleton
                      className="mb-2.5 w-full rounded-lg"
                      style={{ height: h }}
                    />
                  </div>
                ))}
              </Masonry>
            ) : isError && entries.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-4 py-12 text-center text-sm text-muted-foreground">
                {t("canvases.library.load_failed")}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => query.refetch()}
                >
                  {t("actions.retry")}
                </Button>
              </div>
            ) : entries.length === 0 && !hasNextPage ? (
              <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                <Library
                  className="size-8 text-muted-foreground/60"
                  aria-hidden
                />
                <p className="text-sm font-medium">
                  {filtersActive
                    ? t("canvases.library.no_results")
                    : t("canvases.library.empty_title")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {filtersActive
                    ? t("canvases.library.no_results_description")
                    : t("canvases.library.empty_description")}
                </p>
                {filtersActive && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    onClick={clearFilters}
                  >
                    {t("canvases.library.clear_filters")}
                  </Button>
                )}
              </div>
            ) : (
              <div role="list" aria-label={t("canvases.library.results")}>
                <Masonry
                  breakpointCols={columns}
                  className="-ml-2.5 flex w-auto"
                  columnClassName="min-w-0 bg-clip-padding"
                >
                  {entries.map((entry, index) => (
                    <div
                      key={entry.bookmark.id}
                      role="listitem"
                      className="pl-2.5"
                    >
                      <LibraryCard
                        entry={entry}
                        index={index}
                        selected={entry.bookmark.id === selectedId}
                        focusable={
                          index === Math.min(focusIndex, entries.length - 1)
                        }
                        onCanvas={
                          onCanvasBookmarkIds?.has(entry.bookmark.id) ?? false
                        }
                        showDescription={prefs.showDescriptions}
                        onPointerDown={onCardPointerDown}
                        onActivate={onCardActivate}
                        onKeyDown={onCardKeyDown}
                        onFocusIndex={setFocusIndex}
                      />
                    </div>
                  ))}
                </Masonry>
              </div>
            )}
            <div ref={sentinelRef} className="h-px" />
            {isFetchingNextPage && (
              <div className="flex justify-center py-3">
                <Loader2
                  className="size-4 animate-spin text-muted-foreground"
                  aria-hidden
                />
              </div>
            )}
          </div>

          {selected && (
            <LibraryDetail
              entry={selected}
              canAdd={dropTarget !== null}
              onAdd={() => addToCanvas(selected)}
              onClose={() => setSelectedId(null)}
            />
          )}
        </aside>
      </div>
      {drag.overlay}
    </>
  );
}

function LibraryDetail({
  entry,
  canAdd,
  onAdd,
  onClose,
}: {
  entry: LibraryEntry;
  canAdd: boolean;
  onAdd: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { bookmark, preview, platform, description } = entry;
  const [imageFailed, setImageFailed] = useState(false);
  const favicon =
    bookmark.content.type === "link" ? bookmark.content.favicon : null;
  return (
    <div
      role="dialog"
      aria-label={preview.title || t("canvases.untitled_reference")}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      className="shrink-0 border-t bg-card p-3 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.25)] animate-in fade-in-0 slide-in-from-bottom-4 motion-reduce:animate-none"
    >
      <div className="flex gap-3">
        {preview.imageUrl && !imageFailed && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview.imageUrl}
            alt=""
            draggable={false}
            onError={() => setImageFailed(true)}
            className="size-16 shrink-0 rounded-md bg-muted object-cover"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-1.5">
            <PlatformBadge
              platform={platform}
              favicon={favicon}
              className="mt-0.5"
            />
            <h3 className="line-clamp-2 flex-1 text-sm font-medium leading-snug">
              {preview.title || t("canvases.untitled_reference")}
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("actions.close")}
              className="-mr-1 -mt-1 flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          {preview.subtitle && (
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {preview.subtitle}
            </div>
          )}
          {description && (
            <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">
              {description}
            </p>
          )}
          {bookmark.tags.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {bookmark.tags.slice(0, 6).map((tag) => (
                <span
                  key={tag.id}
                  className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                >
                  #{tag.name}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {canAdd && (
          <Button size="sm" className="h-8 gap-1" onClick={onAdd}>
            <Plus className="size-3.5" aria-hidden />
            {t("canvases.library.add_to_canvas")}
          </Button>
        )}
        {preview.sourceUrl && (
          <Button asChild size="sm" variant="outline" className="h-8 gap-1">
            <a
              href={preview.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink className="size-3.5" aria-hidden />
              {t("canvases.library.open_original")}
            </a>
          </Button>
        )}
        <Button asChild size="sm" variant="ghost" className="h-8">
          <Link href={`/dashboard/preview/${bookmark.id}`} target="_blank">
            {t("canvases.library.open_in_karakeep")}
          </Link>
        </Button>
      </div>
    </div>
  );
}
