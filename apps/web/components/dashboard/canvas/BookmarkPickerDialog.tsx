"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/lib/i18n/client";
import { useInfiniteQuery } from "@tanstack/react-query";

import { useTRPC } from "@karakeep/shared-react/trpc";

import { getBookmarkPreview } from "./bookmarkPreview";

export default function BookmarkPickerDialog({
  open,
  onOpenChange,
  onPick,
  onCanvas,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (bookmarkId: string) => void;
  onCanvas: Set<string>;
}) {
  const { t } = useTranslation();
  const api = useTRPC();
  const [search, setSearch] = useState("");
  const query = useInfiniteQuery(
    api.bookmarks.getBookmarks.infiniteQueryOptions(
      { limit: 100, useCursorV2: true },
      {
        enabled: open,
        initialCursor: null,
        getNextPageParam: (lastPage) => lastPage.nextCursor,
      },
    ),
  );

  const results = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (query.data?.pages ?? [])
      .flatMap((p) => p.bookmarks)
      .map((b) => ({ bookmark: b, preview: getBookmarkPreview(b) }))
      .filter(
        ({ preview }) =>
          !needle ||
          `${preview.title} ${preview.subtitle ?? ""}`
            .toLowerCase()
            .includes(needle),
      );
  }, [query.data, search]);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setSearch("");
        onOpenChange(o);
      }}
    >
      {/* Fixed height so results don't jump around while filtering. */}
      <DialogContent className="flex h-[min(80vh,36rem)] flex-col gap-3 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("canvases.add_reference")}</DialogTitle>
        </DialogHeader>
        <Input
          autoFocus
          placeholder={t("canvases.find_bookmark")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="-mx-2 min-h-0 flex-1 overflow-y-auto">
          {results.map(({ bookmark, preview }) => (
            <button
              key={bookmark.id}
              type="button"
              className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
              onClick={() => {
                setSearch("");
                onPick(bookmark.id);
              }}
            >
              <div className="size-12 shrink-0 overflow-hidden rounded bg-muted">
                {preview.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview.imageUrl}
                    alt=""
                    className="size-full object-cover"
                    loading="lazy"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {preview.title || t("canvases.untitled_reference")}
                </div>
                {preview.subtitle && (
                  <div className="truncate text-xs text-muted-foreground">
                    {preview.subtitle}
                  </div>
                )}
              </div>
              {onCanvas.has(bookmark.id) && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t("canvases.on_canvas")}
                </span>
              )}
            </button>
          ))}
          {query.isFetched && results.length === 0 && (
            <p className="p-4 text-center text-sm text-muted-foreground">
              {t("canvases.no_bookmarks")}
            </p>
          )}
          {query.hasNextPage && (
            <div className="flex justify-center p-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={query.isFetchingNextPage}
                onClick={() => query.fetchNextPage()}
              >
                {t("actions.load_more")}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
