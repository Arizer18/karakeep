"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import ActionConfirmingDialog from "@/components/ui/action-confirming-dialog";
import { ActionButton } from "@/components/ui/action-button";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import { useTranslation } from "@/lib/i18n/client";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  LayoutDashboard,
  Maximize,
  MoreHorizontal,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import { useTRPC } from "@karakeep/shared-react/trpc";

import type { BookmarkPreview } from "./bookmarkPreview";
import type { CanvasItem, ItemPointerAction } from "./CanvasItemView";
import type {
  CanvasLatest,
  CanvasSaveHandlers,
  CanvasView,
} from "./canvasSaveQueue";
import BookmarkPickerDialog from "./BookmarkPickerDialog";
import { getBookmarkPreview } from "./bookmarkPreview";
import { itemsToLoad, takeCanvasDraft, writeCanvasDraft } from "./canvasDrafts";
import { sendKeepaliveSave } from "./canvasKeepaliveSave";
import CanvasItemView from "./CanvasItemView";
import CanvasNameDialog from "./CanvasNameDialog";
import { createCanvasSaveQueue } from "./canvasSaveQueue";
import { useCanvasLeaveGuard } from "./useCanvasLeaveGuard";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;
const SAVE_DELAY_MS = 600;
const MIN_W = 120;
const MIN_H = 80;

type View = CanvasView;

type Interaction =
  | { type: "pan"; startX: number; startY: number; orig: View }
  | {
      type: "move" | "resize";
      key: string;
      startX: number;
      startY: number;
      orig: CanvasItem;
    };

type SaveStatus = "idle" | "saving" | "saved" | "error" | "conflict";

function toCanvasItems(
  rows: {
    id: string;
    bookmarkId: string | null;
    kind: CanvasItem["kind"];
    x: number;
    y: number;
    width: number;
    height: number;
    content: string;
    parentItemId?: string | null;
    style?: Record<string, unknown>;
    data?: Record<string, unknown>;
  }[],
): CanvasItem[] {
  return rows.map((v) => ({
    key: v.id,
    bookmarkId: v.bookmarkId,
    kind: v.kind,
    x: v.x,
    y: v.y,
    width: v.width,
    height: v.height,
    content: v.content,
    parentItemId: v.parentItemId ?? null,
    style: v.style ?? {},
    data: v.data ?? {},
  }));
}

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

let keyCounter = 0;
const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `local-${Date.now()}-${keyCounter++}`;

export default function CanvasWorkspace() {
  const { t } = useTranslation();
  const api = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const boardsQ = useQuery(api.canvases.list.queryOptions());
  const saveMutation = useMutation(api.canvases.save.mutationOptions());
  const saveViewportMutation = useMutation(
    api.canvases.saveViewport.mutationOptions(),
  );
  const createMutation = useMutation(api.canvases.create.mutationOptions());
  const renameMutation = useMutation(api.canvases.rename.mutationOptions());
  const deleteMutation = useMutation(api.canvases.delete.mutationOptions());

  // The selected canvas lives in the URL so a refresh reopens it.
  const requestedId = searchParams.get("canvas");
  const boards = boardsQ.data;
  const board =
    boards?.find((b) => b.id === requestedId) ?? boards?.[0] ?? undefined;
  const boardId = board?.id ?? "";

  const [items, setItems] = useState<CanvasItem[]>([]);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const [hydratedFor, setHydratedFor] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  // The conflict is about edits recovered from a closed tab, not a live one.
  const [recovered, setRecovered] = useState(false);
  const [resolving, setResolving] = useState(false);
  // Identifies this tab's local drafts.
  const [tabId] = useState(newKey);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // A canvas switch lasts until the URL points at the new canvas.
  const [pendingSwitch, setPendingSwitch] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const switching =
    !!pendingSwitch &&
    pendingSwitch.from === boardId &&
    requestedId !== pendingSwitch.to;
  // A note just added with "Add note", so typing goes straight into it.
  const [focusKey, setFocusKey] = useState<string | null>(null);

  const surfaceRef = useRef<HTMLDivElement>(null);
  const interaction = useRef<Interaction | null>(null);
  // Latest state for callbacks that outlive a render (timers, unmount, wheel).
  const latest = useRef({ boardId, items, view });
  latest.current = { boardId, items, view };
  const lastTap = useRef<{ key: string; at: number } | null>(null);
  // Save callbacks read the latest render's values; the queue itself is
  // created once and also runs from unmount and pagehide.
  const saveHandlers = useRef<CanvasSaveHandlers | null>(null);
  saveHandlers.current = {
    // Saves made while leaving the page go out with keepalive when they fit.
    saveItems: (input, { keepalive }) =>
      (keepalive && sendKeepaliveSave(input)) ||
      saveMutation.mutateAsync(input),
    saveViewport: saveViewportMutation.mutateAsync,
    fetchLatest: async (canvasId): Promise<CanvasLatest> => {
      const data = await queryClient.fetchQuery(
        api.canvases.get.queryOptions({ canvasId }, { staleTime: 0 }),
      );
      return { version: data.canvas.version, items: toCanvasItems(data.items) };
    },
    onAdopt: (canvasId, adopted) => {
      if (latest.current.boardId !== canvasId) return;
      setItems(adopted);
      setSelectedKey((k) => (adopted.some((i) => i.key === k) ? k : null));
      setStatus("idle");
    },
    onConflict: (canvasId) => {
      if (latest.current.boardId !== canvasId) return;
      setRecovered(false);
      setStatus("conflict");
    },
    saveDraft: (canvasId, draft) =>
      writeCanvasDraft(window.localStorage, tabId, canvasId, draft),
    onSaving: () => setStatus("saving"),
    onSaved: (canvasId) => {
      void queryClient.invalidateQueries({
        queryKey: api.canvases.get.queryKey({ canvasId }),
        refetchType: "none",
      });
      // Viewport changes don't count: only item edits make it "Saving…".
      if (latest.current.boardId === canvasId && !queue.hasUnsavedItems()) {
        setStatus("saved");
      }
    },
    onError: (canvasId, e) => {
      if (latest.current.boardId === canvasId) setStatus("error");
      toast({
        variant: "destructive",
        description: `${t("canvases.save_failed")}: ${e.message}`,
      });
    },
  };
  const [queue] = useState(() =>
    createCanvasSaveQueue(
      () => ({
        canvasId: latest.current.boardId,
        items: latest.current.items,
        view: latest.current.view,
      }),
      () => saveHandlers.current!,
    ),
  );

  const boardQ = useQuery(
    api.canvases.get.queryOptions(
      { canvasId: boardId },
      { enabled: !!boardId },
    ),
  );

  // Load the server state once per canvas selection. Later refetches (window
  // focus, invalidation) must not clobber local edits.
  useEffect(() => {
    const data = boardQ.data;
    if (
      !boardId ||
      hydratedFor === boardId ||
      !data ||
      data.canvas.id !== boardId ||
      boardQ.isFetching ||
      // Leaving this canvas: don't reload it from (stale) cache meanwhile.
      switching
    ) {
      return;
    }
    // Edits a closed tab couldn't confirm come back as local edits.
    const { items: loaded, restored } = itemsToLoad(
      { version: data.canvas.version, items: toCanvasItems(data.items) },
      takeCanvasDraft(window.localStorage, boardId),
    );
    setItems(loaded);
    setView({
      x: data.canvas.viewportX,
      y: data.canvas.viewportY,
      zoom: data.canvas.zoom,
    });
    setSelectedKey(null);
    setFocusKey(null);
    setPendingSwitch(null);
    queue.reset(data.canvas.version, restored);
    setRecovered(!!restored && queue.isConflict());
    setStatus(queue.isConflict() ? "conflict" : "idle");
    setHydratedFor(boardId);
  }, [boardId, boardQ.data, boardQ.isFetching, hydratedFor, queue, switching]);

  const hydrated = !!boardId && hydratedFor === boardId;

  const flush = queue.flush;

  // Debounced autosave.
  useEffect(() => {
    if (!hydrated || !queue.isDirty()) return;
    const timer = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [hydrated, items, view, flush, queue]);

  useCanvasLeaveGuard(queue);

  // Pick up changes made elsewhere when coming back to the tab, as long as
  // there's nothing unsaved here.
  useEffect(() => {
    if (!hydrated) return;
    const check = () => {
      if (document.visibilityState === "visible") void queue.checkForChanges();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [hydrated, queue]);

  const resolveConflict = async (action: "reload" | "keepMine") => {
    setResolving(true);
    try {
      await (action === "reload" ? queue.reload() : queue.keepMine());
    } catch (e) {
      toast({
        variant: "destructive",
        description: (e as Error).message || t("common.something_went_wrong"),
      });
    } finally {
      setResolving(false);
    }
  };

  const updateItems = useCallback(
    (fn: (prev: CanvasItem[]) => CanvasItem[]) => {
      queue.markItemsDirty();
      setItems(fn);
      setStatus((s) => (s === "error" || s === "conflict" ? s : "saving"));
    },
    [queue],
  );
  const updateView = useCallback(
    (fn: (prev: View) => View) => {
      queue.markViewDirty();
      setView(fn);
    },
    [queue],
  );

  // Leave a canvas only once its edits are saved. If saving fails, stay put
  // with the edits intact; the status shows a retry button.
  const selectBoard = async (id: string) => {
    if (id === boardId || switching) return;
    setPendingSwitch({ from: boardId, to: id });
    const saved = await queue.settle();
    if (!saved) {
      setPendingSwitch(null);
      return;
    }
    setHydratedFor(null);
    const params = new URLSearchParams(searchParams.toString());
    params.set("canvas", id);
    router.replace(`${pathname}?${params.toString()}`);
  };

  // Bookmark metadata for the cards on this canvas.
  const bookmarkIds = useMemo(
    () => [
      ...new Set(items.flatMap((i) => (i.bookmarkId ? [i.bookmarkId] : []))),
    ],
    [items],
  );
  const bookmarkQueries = useQueries({
    queries: bookmarkIds.map((bookmarkId) =>
      api.bookmarks.getBookmark.queryOptions({ bookmarkId }),
    ),
  });
  const previews = new Map<
    string,
    { preview?: BookmarkPreview; missing: boolean }
  >();
  bookmarkIds.forEach((id, i) => {
    const q = bookmarkQueries[i];
    previews.set(id, {
      preview: q?.data ? getBookmarkPreview(q.data) : undefined,
      missing: !!q?.isError,
    });
  });

  // ---- Viewport helpers ----------------------------------------------------

  const surfaceSize = () => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    return { w: rect?.width ?? 800, h: rect?.height ?? 600 };
  };

  const zoomAt = useCallback(
    (factor: number, px: number, py: number) =>
      updateView((v) => {
        const zoom = clampZoom(v.zoom * factor);
        const k = zoom / v.zoom;
        return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
      }),
    [updateView],
  );

  const zoomCentered = (factor: number) => {
    const { w, h } = surfaceSize();
    zoomAt(factor, w / 2, h / 2);
  };

  const fitToContent = () => {
    if (!items.length) {
      updateView(() => ({ x: 0, y: 0, zoom: 1 }));
      return;
    }
    const { w, h } = surfaceSize();
    const minX = Math.min(...items.map((i) => i.x));
    const minY = Math.min(...items.map((i) => i.y));
    const maxX = Math.max(...items.map((i) => i.x + i.width));
    const maxY = Math.max(...items.map((i) => i.y + i.height));
    const pad = 48;
    const zoom = clampZoom(
      Math.min(
        (w - pad * 2) / (maxX - minX),
        (h - pad * 2) / (maxY - minY),
        1.25,
      ),
    );
    updateView(() => ({
      zoom,
      x: (w - (maxX - minX) * zoom) / 2 - minX * zoom,
      y: (h - (maxY - minY) * zoom) / 2 - minY * zoom,
    }));
  };

  // Wheel: scroll pans, pinch (ctrlKey) or ⌘/Ctrl + scroll zooms around the
  // cursor. React's onWheel is passive, so this needs a native listener to be
  // able to stop the browser from zooming or scrolling the page.
  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement;
      const textarea = target.closest("textarea");
      if (
        textarea &&
        !e.ctrlKey &&
        !e.metaKey &&
        textarea.scrollHeight > textarea.clientHeight
      ) {
        return; // Let long notes scroll.
      }
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const factor = Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) * 0.01);
        zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
      } else {
        updateView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [hydrated, updateView, zoomAt]);

  // ---- Items ---------------------------------------------------------------

  const placeNewItem = (width: number, height: number) => {
    const { w, h } = surfaceSize();
    const cascade = (items.length % 6) * 24;
    return {
      x: (w / 2 - view.x) / view.zoom - width / 2 + cascade,
      y: (h / 2 - view.y) / view.zoom - height / 2 + cascade,
    };
  };

  const addBookmark = (bookmarkId: string) => {
    const key = newKey();
    updateItems((prev) => [
      ...prev,
      {
        key,
        bookmarkId,
        kind: "bookmark",
        width: 280,
        height: 240,
        content: "",
        ...placeNewItem(280, 240),
      },
    ]);
    setSelectedKey(key);
    setPickerOpen(false);
  };

  const addNote = () => {
    const key = newKey();
    updateItems((prev) => [
      ...prev,
      {
        key,
        bookmarkId: null,
        kind: "note",
        width: 240,
        height: 180,
        content: "",
        ...placeNewItem(240, 180),
      },
    ]);
    setSelectedKey(key);
    setFocusKey(key);
  };

  const removeItem = useCallback(
    (key: string) => {
      updateItems((prev) => prev.filter((i) => i.key !== key));
      setSelectedKey((s) => (s === key ? null : s));
    },
    [updateItems],
  );

  // Delete/Backspace removes the selected item, Escape clears the selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLElement && el.isContentEditable) ||
        document.querySelector("[role=dialog]")
      ) {
        return;
      }
      if (e.key === "Escape") setSelectedKey(null);
      if ((e.key === "Delete" || e.key === "Backspace") && selectedKey) {
        e.preventDefault();
        removeItem(selectedKey);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedKey, removeItem]);

  // ---- Pointer interactions ------------------------------------------------
  // The surface captures the pointer for every gesture, so drags keep working
  // when the cursor leaves the item or the resize handle.

  const startItemAction = (
    e: React.PointerEvent,
    item: CanvasItem,
    action: ItemPointerAction,
  ) => {
    if (e.button !== 0) return;
    setSelectedKey(item.key);
    if (action === "select") return;
    e.preventDefault();
    e.stopPropagation();
    // Bring to front; array order is the stacking order and is persisted.
    if (items[items.length - 1]?.key !== item.key) {
      updateItems((prev) => [
        ...prev.filter((i) => i.key !== item.key),
        ...prev.filter((i) => i.key === item.key),
      ]);
    }
    interaction.current = {
      type: action,
      key: item.key,
      startX: e.clientX,
      startY: e.clientY,
      orig: item,
    };
    surfaceRef.current?.setPointerCapture(e.pointerId);
  };

  const onSurfacePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (
      (e.target as HTMLElement).closest("[data-canvas-item],[data-canvas-ui]")
    )
      return;
    setSelectedKey(null);
    (document.activeElement as HTMLElement | null)?.blur?.();
    interaction.current = {
      type: "pan",
      startX: e.clientX,
      startY: e.clientY,
      orig: view,
    };
    surfaceRef.current?.setPointerCapture(e.pointerId);
  };

  const onSurfacePointerMove = (e: React.PointerEvent) => {
    const it = interaction.current;
    if (!it) return;
    const dx = e.clientX - it.startX;
    const dy = e.clientY - it.startY;
    if (it.type === "pan") {
      updateView((v) => ({ ...v, x: it.orig.x + dx, y: it.orig.y + dy }));
      return;
    }
    const wdx = dx / view.zoom;
    const wdy = dy / view.zoom;
    updateItems((prev) =>
      prev.map((i) => {
        if (i.key !== it.key) return i;
        return it.type === "move"
          ? { ...i, x: it.orig.x + wdx, y: it.orig.y + wdy }
          : {
              ...i,
              width: Math.max(MIN_W, it.orig.width + wdx),
              height: Math.max(MIN_H, it.orig.height + wdy),
            };
      }),
    );
  };

  const endInteraction = (e: React.PointerEvent) => {
    const it = interaction.current;
    if (!it) return;
    interaction.current = null;
    // A second tap on a bookmark card without dragging opens it. (dblclick
    // isn't usable: with pointer capture it targets the surface.)
    if (
      it.type === "move" &&
      it.orig.kind === "bookmark" &&
      Math.hypot(e.clientX - it.startX, e.clientY - it.startY) < 4
    ) {
      const now = Date.now();
      if (lastTap.current?.key === it.key && now - lastTap.current.at < 400) {
        lastTap.current = null;
        router.push(`/dashboard/preview/${it.orig.bookmarkId}`);
      } else {
        lastTap.current = { key: it.key, at: now };
      }
    }
    if (surfaceRef.current?.hasPointerCapture(e.pointerId)) {
      surfaceRef.current.releasePointerCapture(e.pointerId);
    }
  };

  // ---- Canvas management ---------------------------------------------------

  const refreshBoards = () =>
    queryClient.invalidateQueries({ queryKey: api.canvases.list.queryKey() });

  const createBoard = async (name: string) => {
    try {
      const row = await createMutation.mutateAsync({ name });
      await refreshBoards();
      setCreateOpen(false);
      if (row) await selectBoard(row.id);
    } catch (e) {
      toast({
        variant: "destructive",
        description: (e as Error).message || t("common.something_went_wrong"),
      });
    }
  };

  const renameBoard = async (name: string) => {
    if (!boardId) return;
    try {
      await renameMutation.mutateAsync({ canvasId: boardId, name });
      await refreshBoards();
      setRenameOpen(false);
    } catch (e) {
      toast({
        variant: "destructive",
        description: (e as Error).message || t("common.something_went_wrong"),
      });
    }
  };

  const deleteBoard = async () => {
    if (!boardId) return;
    try {
      queue.reset();
      await deleteMutation.mutateAsync({ canvasId: boardId });
      setDeleteOpen(false);
      setHydratedFor(null);
      await refreshBoards();
      router.replace(pathname);
    } catch (e) {
      toast({
        variant: "destructive",
        description: (e as Error).message || t("common.something_went_wrong"),
      });
    }
  };

  const onCanvas = useMemo(() => new Set(bookmarkIds), [bookmarkIds]);

  const nameDialogs = (
    <>
      <CanvasNameDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t("canvases.new_canvas")}
        submitLabel={t("actions.create")}
        pending={createMutation.isPending}
        onSubmit={createBoard}
      />
      <CanvasNameDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title={t("canvases.rename_canvas")}
        submitLabel={t("actions.save")}
        initialName={board?.name}
        pending={renameMutation.isPending}
        onSubmit={renameBoard}
      />
    </>
  );

  // ---- Render --------------------------------------------------------------

  if (boardsQ.isSuccess && !boards?.length) {
    return (
      <div className="flex h-[calc(100dvh-10rem)] min-h-[360px] items-center justify-center sm:h-[calc(100dvh-6.5rem-2px)]">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutDashboard />
            </EmptyMedia>
            <EmptyTitle>{t("canvases.empty_title")}</EmptyTitle>
            <EmptyDescription>
              {t("canvases.empty_description")}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-1 size-4" />
              {t("canvases.new_canvas")}
            </Button>
          </EmptyContent>
        </Empty>
        {nameDialogs}
      </div>
    );
  }

  const statusLabel =
    status === "saving"
      ? t("canvases.saving")
      : status === "saved"
        ? t("canvases.saved")
        : status === "error"
          ? t("canvases.save_failed")
          : status === "conflict"
            ? recovered
              ? t("canvases.recovered_changes")
              : t("canvases.conflict")
            : "";

  return (
    <div className="flex h-[calc(100dvh-10rem)] min-h-[360px] flex-col gap-3 sm:h-[calc(100dvh-6.5rem-2px)]">
      <header className="flex flex-wrap items-center gap-2">
        <Select
          value={boardId}
          onValueChange={(id) => void selectBoard(id)}
          disabled={switching}
        >
          <SelectTrigger
            aria-label={t("canvases.canvas")}
            className="h-9 w-auto min-w-40 max-w-[16rem] border-none bg-transparent px-2 text-lg font-semibold shadow-none hover:bg-accent focus:ring-0"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(boards ?? []).map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={t("actions.more_options")}
              disabled={!boardId}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => setRenameOpen(true)}>
              <Pencil className="mr-2 size-4" />
              {t("actions.rename")}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => setDeleteOpen(true)}
            >
              <Trash2 className="mr-2 size-4" />
              {t("actions.delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <span
          className={
            status === "error" || status === "conflict"
              ? "text-xs text-destructive"
              : "text-xs text-muted-foreground"
          }
          aria-live="polite"
        >
          {statusLabel}
        </span>
        {status === "error" && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => void flush()}
          >
            {t("canvases.retry_save")}
          </Button>
        )}
        {status === "conflict" && (
          <>
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={resolving}
              onClick={() => void resolveConflict("reload")}
            >
              {t("canvases.reload")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={resolving}
              onClick={() => void resolveConflict("keepMine")}
            >
              {t("canvases.keep_mine")}
            </Button>
          </>
        )}
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="mr-1 size-4" />
          {t("canvases.new_canvas")}
        </Button>
      </header>

      <div
        ref={surfaceRef}
        className="relative flex-1 touch-none select-none overflow-hidden rounded-xl border bg-muted/40"
        onPointerDown={onSurfacePointerDown}
        onPointerMove={onSurfacePointerMove}
        onPointerUp={endInteraction}
        onPointerCancel={endInteraction}
        onLostPointerCapture={() => {
          interaction.current = null;
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-50"
          style={{
            backgroundImage:
              "radial-gradient(hsl(var(--muted-foreground) / 0.5) 1px, transparent 1px)",
            backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`,
            backgroundPosition: `${view.x}px ${view.y}px`,
          }}
        />

        {hydrated && (
          <div
            className="absolute left-0 top-0 origin-top-left"
            style={{
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            }}
          >
            {items.map((item) => {
              const p = item.bookmarkId
                ? previews.get(item.bookmarkId)
                : undefined;
              return (
                <CanvasItemView
                  key={item.key}
                  item={item}
                  selected={selectedKey === item.key}
                  autoFocus={focusKey === item.key}
                  preview={p?.preview}
                  previewMissing={!!p?.missing}
                  onPointerAction={(e, action) =>
                    startItemAction(e, item, action)
                  }
                  onContentChange={(content) =>
                    updateItems((prev) =>
                      prev.map((i) =>
                        i.key === item.key ? { ...i, content } : i,
                      ),
                    )
                  }
                  onRemove={() => removeItem(item.key)}
                />
              );
            })}
          </div>
        )}

        {hydrated && items.length === 0 && (
          <p className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto max-w-sm -translate-y-1/2 px-6 text-center text-sm text-muted-foreground">
            {t("canvases.empty_canvas_hint")}
          </p>
        )}

        {boardQ.isError && (
          <p className="absolute inset-x-0 top-1/2 text-center text-sm text-destructive">
            {boardQ.error.message}
          </p>
        )}

        <div
          data-canvas-ui
          className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border bg-background/90 p-1 shadow-lg backdrop-blur"
        >
          <Button
            variant="ghost"
            size="sm"
            className="rounded-full"
            disabled={!hydrated}
            onClick={() => setPickerOpen(true)}
            title={t("canvases.add_reference")}
          >
            <Plus className="size-4 sm:mr-1" />
            <span className="hidden sm:inline">
              {t("canvases.add_reference")}
            </span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="rounded-full"
            disabled={!hydrated}
            onClick={addNote}
            title={t("canvases.add_note")}
          >
            <StickyNote className="size-4 sm:mr-1" />
            <span className="hidden sm:inline">{t("canvases.add_note")}</span>
          </Button>
          <div className="mx-1 h-5 w-px bg-border" />
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            aria-label={t("canvases.zoom_out")}
            title={t("canvases.zoom_out")}
            onClick={() => zoomCentered(1 / 1.2)}
          >
            <ZoomOut className="size-4" />
          </Button>
          <button
            type="button"
            className="w-12 text-center text-xs tabular-nums text-muted-foreground hover:text-foreground"
            title={t("canvases.fit_to_content")}
            onClick={fitToContent}
          >
            {Math.round(view.zoom * 100)}%
          </button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            aria-label={t("canvases.zoom_in")}
            title={t("canvases.zoom_in")}
            onClick={() => zoomCentered(1.2)}
          >
            <ZoomIn className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            aria-label={t("canvases.fit_to_content")}
            title={t("canvases.fit_to_content")}
            onClick={fitToContent}
          >
            <Maximize className="size-4" />
          </Button>
        </div>
      </div>

      <BookmarkPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onPick={addBookmark}
        onCanvas={onCanvas}
      />
      {nameDialogs}
      <ActionConfirmingDialog
        open={deleteOpen}
        setOpen={setDeleteOpen}
        title={t("canvases.delete_canvas")}
        description={t("canvases.delete_canvas_confirm", {
          name: board?.name ?? "",
        })}
        actionButton={() => (
          <ActionButton
            variant="destructive"
            loading={deleteMutation.isPending}
            onClick={deleteBoard}
          >
            {t("actions.delete")}
          </ActionButton>
        )}
      />
    </div>
  );
}
