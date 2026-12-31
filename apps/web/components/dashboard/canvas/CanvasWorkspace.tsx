"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import ActionConfirmingDialog from "@/components/ui/action-confirming-dialog";
import { ActionButton } from "@/components/ui/action-button";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { toast } from "@/components/ui/sonner";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { LayoutDashboard, Maximize, Plus, ZoomIn, ZoomOut } from "lucide-react";

import { useTRPC } from "@karakeep/shared-react/trpc";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import { zUploadResponseSchema } from "@karakeep/shared/types/uploads";
import { getAssetUrl } from "@karakeep/shared/utils/assetUtils";

import type { CanvasCardContextValue } from "./canvasCardBodies";
import type { CanvasCommand } from "./CanvasContextMenu";
import type { CanvasClip } from "./canvasItemOps";
import type { CardPatch } from "./CanvasItemView";
import type { CanvasToolId, SelectionAction } from "./CanvasToolbar";
import type {
  CanvasItem,
  CanvasItemKind,
  ConnectorEnd,
  Point,
} from "./canvasTypes";
import type { ShortcutCommand } from "./useCanvasShortcuts";
import BookmarkPickerDialog from "./BookmarkPickerDialog";
import { getBookmarkPreview } from "./bookmarkPreview";
import {
  CanvasCardContext,
  cardBodies,
  documentBody,
} from "./canvasCardBodies";
import CanvasConnectorLayer from "./CanvasConnectorLayer";
import CanvasContextMenu from "./CanvasContextMenu";
import { useCanvasDnd } from "./canvasDnd";
import {
  boundsOf,
  clampZoom,
  findFreeSpot,
  itemBox,
  toWorld,
} from "./canvasGeometry";
import CanvasHeader from "./CanvasHeader";
import { createCanvasHistory } from "./canvasHistory";
import {
  cloneClip,
  clipText,
  copyItems,
  deleteItems,
  groupIntoColumn,
  moveIntoColumn,
  moveItems,
  moveLayer,
  newKey,
  releaseFromColumns,
} from "./canvasItemOps";
import CanvasItemView from "./CanvasItemView";
import {
  canJoinColumn,
  columnAt,
  columnDropSlot,
  columnOf,
  indexItems,
  renderOrder,
} from "./canvasLayout";
import CanvasNameDialog from "./CanvasNameDialog";
import CanvasShortcutsSheet from "./CanvasShortcutsSheet";
import CanvasToolbar, { CANVAS_TOOLS } from "./CanvasToolbar";
import { boardCanvasId, connectorData } from "./canvasTypes";
import BookmarkLibraryPanel from "./library/BookmarkLibraryPanel";
import { useCanvasDocument } from "./useCanvasDocument";
import { emptyOverlay, useCanvasInteractions } from "./useCanvasInteractions";
import { useCanvasShortcuts } from "./useCanvasShortcuts";

const ALL_TOOLS = CANVAS_TOOLS.map((tool) => tool.id);
// What a server from before the workspace items understands.
const BASIC_TOOLS: CanvasToolId[] = ["note", "link"];

// The internal clipboard; the system clipboard gets the plain text.
let clipboard: { clip: CanvasClip; text: string; cut: boolean } | null = null;

const isUrl = (text: string) => {
  if (!/^https?:\/\/\S+$/i.test(text)) return false;
  try {
    new URL(text);
    return true;
  } catch {
    return false;
  }
};

export default function CanvasWorkspace() {
  const { t } = useTranslation();
  const api = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const boardsQ = useQuery(api.canvases.list.queryOptions());
  const createMutation = useMutation(api.canvases.create.mutationOptions());
  const renameMutation = useMutation(api.canvases.rename.mutationOptions());
  const deleteMutation = useMutation(api.canvases.delete.mutationOptions());
  const duplicateMutation = useMutation(
    api.canvases.duplicate.mutationOptions(),
  );
  const moveMutation = useMutation(
    api.canvases.moveItemsToBoard.mutationOptions(),
  );
  const createBookmarkMutation = useMutation(
    api.bookmarks.createBookmark.mutationOptions(),
  );

  // The selected canvas lives in the URL so a refresh reopens it.
  const requestedId = searchParams.get("canvas");
  const boards = boardsQ.data;
  const roots = useMemo(
    () => (boards ?? []).filter((b) => !b.parentCanvasId),
    [boards],
  );
  const board =
    boards?.find((b) => b.id === requestedId) ?? roots[0] ?? boards?.[0];
  const boardId = board?.id ?? "";

  // A canvas switch lasts until the URL points at the new canvas.
  const [pendingSwitch, setPendingSwitch] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const switching =
    !!pendingSwitch &&
    pendingSwitch.from === boardId &&
    requestedId !== pendingSwitch.to;

  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [overlay, setOverlayState] = useState(emptyOverlay);
  const setOverlay = useCallback(
    (patch: Partial<typeof emptyOverlay>) =>
      setOverlayState((o) => ({ ...o, ...patch })),
    [],
  );
  const [history] = useState(createCanvasHistory);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [picker, setPicker] = useState<{ open: boolean; at: Point | null }>({
    open: false,
    at: null,
  });
  const [boardDialog, setBoardDialog] = useState<{ at: Point | null } | null>(
    null,
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const uploadAt = useRef<Point | null>(null);
  const pasteCount = useRef(0);
  const lastPointer = useRef<Point | null>(null);

  const doc = useCanvasDocument(boardId, {
    switching,
    onReplaced: () => {
      history.clear();
      setSelection(new Set());
      setEditingKey(null);
    },
  });
  const { items, view, updateItems, updateView, queue, hydrated } = doc;
  const index = useMemo(() => indexItems(items), [items]);

  // Servers from before the workspace items don't keep styles, kinds or
  // nested boards: offer only what they can save.
  const fullServer =
    !doc.boardQ.data || "parentCanvasId" in doc.boardQ.data.canvas;
  const tools = fullServer ? ALL_TOOLS : BASIC_TOOLS;

  const crumbsQ = useQuery(
    api.canvases.breadcrumbs.queryOptions(
      { canvasId: boardId },
      { enabled: !!boardId && fullServer },
    ),
  );
  const crumbs = crumbsQ.data?.length
    ? crumbsQ.data
    : board
      ? [{ id: board.id, name: board.name }]
      : [];
  const rootId = crumbs[0]?.id ?? boardId;

  // ---- Bookmarks and boards shown on cards ---------------------------------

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
  const bookmarkData = bookmarkQueries.map((q) => q.data);
  const bookmarkErrors = bookmarkQueries.map((q) => q.isError).join();
  // Changes when any bookmark loads or updates (a fixed-size dependency).
  const bookmarkStamp = bookmarkQueries.map((q) => q.dataUpdatedAt).join();
  const cardContext = useMemo<CanvasCardContextValue>(() => {
    const previews: CanvasCardContextValue["previews"] = new Map();
    bookmarkIds.forEach((id, i) => {
      const data = bookmarkData[i];
      previews.set(id, {
        bookmark: data,
        preview: data ? getBookmarkPreview(data) : undefined,
        missing: bookmarkErrors.split(",")[i] === "true",
      });
    });
    const boardInfo: CanvasCardContextValue["boards"] = new Map(
      (boards ?? []).map((b) => [
        b.id,
        { name: b.name, itemCount: b.itemCount ?? 0 },
      ]),
    );
    return { previews, boards: boardInfo };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookmarkIds, boards, bookmarkErrors, bookmarkStamp]);
  const onCanvas = useMemo(() => new Set(bookmarkIds), [bookmarkIds]);

  const bookmarkOf = (id: string) => bookmarkData[bookmarkIds.indexOf(id)];

  // Leaving edit mode takes the focus out of the card, so keys go back to
  // the canvas.
  useEffect(() => {
    if (editingKey) return;
    const el = document.activeElement;
    if (
      el instanceof HTMLElement &&
      el.closest("[data-canvas-item],[data-connector-key]")
    ) {
      el.blur();
    }
  }, [editingKey]);

  // ---- Viewport helpers ----------------------------------------------------

  const surfaceRef = useRef<HTMLDivElement>(null);
  const surfaceSize = () => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    return { w: rect?.width ?? 800, h: rect?.height ?? 600 };
  };
  const clientToWorld = (x: number, y: number) => {
    const rect = surfaceRef.current!.getBoundingClientRect();
    return toWorld(view, x - rect.left, y - rect.top);
  };
  const viewCentre = () => {
    const { w, h } = surfaceSize();
    return toWorld(view, w / 2, h / 2);
  };
  const zoomCentered = (factor: number) => {
    const { w, h } = surfaceSize();
    interactions.zoomAt(factor, w / 2, h / 2);
  };
  const fitToContent = () => {
    const box = boundsOf(
      items.filter((i) => i.kind !== "connector").map(itemBox),
    );
    if (!box) {
      updateView(() => ({ x: 0, y: 0, zoom: 1 }));
      return;
    }
    const { w, h } = surfaceSize();
    const pad = 48;
    const zoom = clampZoom(
      Math.min((w - pad * 2) / box.width, (h - pad * 2) / box.height, 1.25),
    );
    updateView(() => ({
      zoom,
      x: (w - box.width * zoom) / 2 - box.x * zoom,
      y: (h - box.height * zoom) / 2 - box.y * zoom,
    }));
  };

  // ---- Editing helpers -----------------------------------------------------

  /** An edit that can be undone; `tag` merges quick edits of one kind. */
  const change = useCallback(
    (fn: (prev: CanvasItem[]) => CanvasItem[], tag?: string) => {
      history.record(doc.latest.current.items, tag);
      updateItems(fn);
    },
    [history, updateItems, doc.latest],
  );

  const select = (keys: Iterable<string>) => setSelection(new Set(keys));

  /** Top-left for a w×h card: centred on `at`, or a free spot in view. */
  const placeAt = (w: number, h: number, at: Point | null): Point => {
    if (at) return { x: at.x - w / 2, y: at.y - h / 2 };
    const boxes = items
      .filter((i) => i.kind !== "connector" && !columnOf(index, i))
      .map(itemBox);
    return findFreeSpot(boxes, viewCentre(), w, h);
  };

  /** Adds an item (dropped on a column: into it) and selects it. */
  const addItem = (
    item: Omit<CanvasItem, "key" | "x" | "y">,
    at: Point | null,
    edit = false,
  ) => {
    const key = newKey();
    const pos = placeAt(item.width, item.height, at);
    const full: CanvasItem = { ...item, key, ...pos };
    const col =
      at && canJoinColumn(full) ? columnAt(items, at, new Set()) : undefined;
    change((prev) => {
      const next = [...prev, full];
      if (!col) return next;
      const slot = columnDropSlot(indexItems(prev), col, at!.y, new Set());
      return moveIntoColumn(next, new Set([key]), col.key, slot.index);
    });
    select([key]);
    if (edit) setEditingKey(key);
    revealBox({ ...pos, width: item.width, height: item.height });
    return key;
  };

  /** Pans so that a new card placed out of view can be seen. */
  const revealBox = (box: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => {
    const { w, h } = surfaceSize();
    const left = box.x * view.zoom + view.x;
    const top = box.y * view.zoom + view.y;
    const right = left + box.width * view.zoom;
    const bottom = top + box.height * view.zoom;
    if (left >= 0 && top >= 0 && right <= w && bottom <= h) return;
    updateView((v) => ({
      ...v,
      x: w / 2 - (box.x + box.width / 2) * v.zoom,
      y: h / 2 - (box.y + box.height / 2) * v.zoom,
    }));
  };

  const addCard = (
    kind: Exclude<CanvasItemKind, "connector" | "bookmark">,
    at: Point | null,
    {
      edit = true,
      data,
      size,
      content = "",
    }: {
      edit?: boolean;
      data?: Record<string, unknown>;
      size?: { width: number; height: number };
      content?: string;
    } = {},
  ) => {
    const entry = cardBodies[kind];
    const { width, height } = size ?? entry.defaultSize;
    return addItem(
      {
        bookmarkId: null,
        kind,
        width,
        height,
        content,
        parentItemId: null,
        style: {},
        data: { ...entry.defaultData(), ...data },
      },
      at,
      edit,
    );
  };

  const addBookmark = (bookmarkId: string, at: Point | null) => {
    const { width, height } = cardBodies.bookmark.defaultSize;
    addItem(
      {
        bookmarkId,
        kind: "bookmark",
        width,
        height,
        content: "",
        parentItemId: null,
        style: {},
        data: {},
      },
      at,
    );
  };

  const addLine = (from: ConnectorEnd, to: ConnectorEnd) => {
    const key = newKey();
    change((prev) => [
      ...prev,
      {
        key,
        bookmarkId: null,
        kind: "connector",
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        content: "",
        parentItemId: null,
        style: {},
        data: { from, to, arrowEnd: true },
      },
    ]);
    select([key]);
  };

  const createBoardCard = async (name: string, at: Point | null) => {
    try {
      const row = await createMutation.mutateAsync({
        name,
        parentCanvasId: boardId,
      });
      await queryClient.invalidateQueries({
        queryKey: api.canvases.list.queryKey(),
      });
      setBoardDialog(null);
      if (row)
        addCard("board", at, { edit: false, data: { canvasId: row.id } });
    } catch (e) {
      toast({
        variant: "destructive",
        description: (e as Error).message || t("common.something_went_wrong"),
      });
    }
  };

  const createTool = (tool: CanvasToolId, client: Point | null) => {
    const at = client ? clientToWorld(client.x, client.y) : null;
    switch (tool) {
      case "note":
      case "todo":
      case "table":
      case "sketch":
      case "column":
        addCard(tool, at);
        return;
      case "document":
        addCard("note", at, {
          data: documentBody.defaultData(),
          size: documentBody.defaultSize,
        });
        return;
      case "line": {
        const c = at ?? viewCentre();
        addLine(
          { point: { x: c.x - 90, y: c.y } },
          { point: { x: c.x + 90, y: c.y } },
        );
        return;
      }
      case "link":
        setPicker({ open: true, at });
        return;
      case "upload":
        uploadAt.current = at;
        uploadRef.current?.click();
        return;
      case "board":
        setBoardDialog({ at });
        return;
    }
  };

  const uploadFiles = async (files: File[], at: Point | null) => {
    for (const [n, file] of files.entries()) {
      try {
        const form = new FormData();
        form.append("file", file);
        const resp = await fetch("/api/assets", { method: "POST", body: form });
        if (!resp.ok) throw new Error((await resp.text()) || resp.statusText);
        const asset = zUploadResponseSchema.parse(await resp.json());
        const bookmark = await createBookmarkMutation.mutateAsync({
          ...asset,
          type: BookmarkTypes.ASSET,
          assetType: asset.contentType === "application/pdf" ? "pdf" : "image",
          source: "web",
        });
        addBookmark(
          bookmark.id,
          at ? { x: at.x + n * 30, y: at.y + n * 30 } : null,
        );
      } catch (e) {
        toast({
          variant: "destructive",
          description: `${t("canvases.upload_failed")}: ${(e as Error).message}`,
        });
      }
    }
  };

  const addLink = async (url: string, at: Point | null) => {
    try {
      // Saving an existing link returns that bookmark (duplicate detection).
      const bookmark = await createBookmarkMutation.mutateAsync({
        type: BookmarkTypes.LINK,
        url,
        source: "web",
      });
      addBookmark(bookmark.id, at);
    } catch (e) {
      toast({
        variant: "destructive",
        description: (e as Error).message || t("common.something_went_wrong"),
      });
    }
  };

  // Copies of board cards get copies of their boards.
  const copyBoards = (copies: CanvasItem[]) => {
    for (const copy of copies) {
      const canvasId = boardCanvasId(copy);
      if (!canvasId) continue;
      duplicateMutation
        .mutateAsync({ canvasId, parentCanvasId: boardId })
        .then((row) => {
          updateItems((prev) =>
            prev.map((i) =>
              i.key === copy.key
                ? { ...i, data: { ...i.data, canvasId: row.id } }
                : i,
            ),
          );
          void queryClient.invalidateQueries({
            queryKey: api.canvases.list.queryKey(),
          });
        })
        .catch((e: Error) =>
          toast({ variant: "destructive", description: e.message }),
        );
    }
  };

  const pasteClip = (
    clip: CanvasClip,
    at: Point | null,
    keepBoards: boolean,
  ) => {
    const box =
      boundsOf(clip.items.filter((i) => i.kind !== "connector").map(itemBox)) ??
      boundsOf(clip.items.map(itemBox));
    if (!box) return;
    let dx: number;
    let dy: number;
    if (at) {
      dx = at.x - (box.x + box.width / 2);
      dy = at.y - (box.y + box.height / 2);
    } else {
      const step = 24 * ++pasteCount.current;
      dx = step;
      dy = step;
    }
    const { items: copies } = cloneClip(clip, dx, dy);
    change((prev) => [...prev, ...copies]);
    select(
      copies
        .filter(
          (c) =>
            !c.parentItemId || !copies.some((p) => p.key === c.parentItemId),
        )
        .map((c) => c.key),
    );
    if (!keepBoards) copyBoards(copies);
  };

  const urlOf = (id: string) =>
    cardContext.previews.get(id)?.preview?.sourceUrl;

  const copySelection = (cut: boolean) => {
    if (!selection.size) return;
    const clip = copyItems(items, selection);
    const text = clipText(clip.items, urlOf);
    clipboard = { clip, text, cut };
    pasteCount.current = 0;
    // The internal clipboard still works without system access.
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    if (cut) deleteSelection();
  };

  const paste = (data?: DataTransfer) => {
    const at = lastPointer.current;
    const files = data ? [...data.files] : [];
    if (files.length && fullServer) {
      void uploadFiles(files, at);
      return;
    }
    const text = data?.getData("text/plain")?.trim() ?? "";
    if (clipboard && (!data || !text || text === clipboard.text.trim())) {
      const { clip, cut } = clipboard;
      // A cut board card moves its board; pasting it again copies it.
      pasteClip(clip, at, cut);
      clipboard.cut = false;
      return;
    }
    if (!text) return;
    if (isUrl(text)) void addLink(text, at);
    else addCard("note", at, { content: text.slice(0, 20000), edit: false });
  };

  const duplicateInPlace = (keys: ReadonlySet<string>) => {
    const { items: copies, keyMap } = cloneClip(copyItems(items, keys), 0, 0);
    updateItems((prev) => [...prev, ...copies]);
    copyBoards(copies);
    return keyMap;
  };

  const deleteSelection = () => {
    if (!selection.size) return;
    const boardsGone = items.filter(
      (i) => selection.has(i.key) && boardCanvasId(i),
    );
    change((prev) => deleteItems(prev, selection));
    setSelection(new Set());
    setEditingKey(null);
    if (boardsGone.length) {
      // Their boards stay, as top-level canvases.
      toast({
        description: t("canvases.board_kept", { count: boardsGone.length }),
      });
    }
  };

  const patchSelected = (fn: (item: CanvasItem) => CanvasItem) =>
    change((prev) => prev.map((i) => (selection.has(i.key) ? fn(i) : i)));

  const patchStyle = (style: Record<string, unknown>) =>
    patchSelected((i) => ({ ...i, style: { ...i.style, ...style } }));

  // ---- Boards ----------------------------------------------------------------

  const selectBoard = async (id: string) => {
    if (id === boardId || switching) return;
    setPendingSwitch({ from: boardId, to: id });
    const saved = await queue.settle();
    if (!saved) {
      setPendingSwitch(null);
      return;
    }
    doc.unload();
    const params = new URLSearchParams(searchParams.toString());
    params.set("canvas", id);
    router.replace(`${pathname}?${params.toString()}`);
  };

  const moveToBoard = async (
    keys: ReadonlySet<string>,
    targetCanvasId: string,
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      // The move works on what's saved: save first.
      if (!(await queue.settle())) return;
      const res = await moveMutation.mutateAsync({
        canvasId: boardId,
        itemIds: [...keys].map((k) => queue.serverId(k)),
        targetCanvasId,
        baseVersion: queue.version(),
      });
      await queue.reload();
      void queryClient.invalidateQueries({
        queryKey: api.canvases.list.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: api.canvases.get.queryKey({ canvasId: targetCanvasId }),
      });
      const target = boards?.find((b) => b.id === targetCanvasId);
      toast({
        description: t("canvases.moved_to_board", {
          count: res.movedIds.length,
          name: target?.name ?? "",
        }),
      });
    } catch (e) {
      const conflict =
        (e as { data?: { code?: string } }).data?.code === "CONFLICT";
      toast({
        variant: "destructive",
        description: conflict
          ? t("canvases.conflict")
          : (e as Error).message || t("common.something_went_wrong"),
      });
      if (conflict) void queue.checkForChanges();
    } finally {
      setBusy(false);
    }
  };

  const openItem = (item: CanvasItem) => {
    const canvasId = boardCanvasId(item);
    if (canvasId) void selectBoard(canvasId);
    else if (item.kind === "bookmark" && item.bookmarkId)
      router.push(`/dashboard/preview/${item.bookmarkId}`);
    else setEditingKey(item.key);
  };

  // ---- Commands (toolbar, menu, shortcuts) --------------------------------

  const selected = items.filter((i) => selection.has(i.key));
  const single = selected.length === 1 ? selected[0] : undefined;
  const downloadUrl = (() => {
    const b = single?.bookmarkId ? bookmarkOf(single.bookmarkId) : undefined;
    return b?.content.type === BookmarkTypes.ASSET
      ? getAssetUrl(b.content.assetId)
      : null;
  })();

  const run = (command: CanvasCommand | ShortcutCommand): boolean => {
    if (typeof command === "object") {
      if ("color" in command) {
        patchSelected((i) =>
          i.kind === "connector"
            ? { ...i, data: { ...i.data, color: command.color } }
            : { ...i, style: { ...i.style, color: command.color } },
        );
      } else {
        const keys = new Set(
          selected.filter((i) => !i.style?.locked).map((i) => i.key),
        );
        if (!keys.size) return true;
        change(
          (prev) =>
            moveItems(
              prev,
              new Map(
                prev.filter((i) => keys.has(i.key)).map((i) => [i.key, i]),
              ),
              command.nudge.dx,
              command.nudge.dy,
            ),
          "nudge",
        );
      }
      return true;
    }
    switch (command) {
      case "escape":
        if (interactions.cancel()) return true;
        if (menu) setMenu(null);
        else if (editingKey) setEditingKey(null);
        else if (selection.size) setSelection(new Set());
        else return false;
        return true;
      case "undo":
      case "redo": {
        const next =
          command === "undo" ? history.undo(items) : history.redo(items);
        if (next) {
          updateItems(() => next);
          setSelection(
            (s) => new Set([...s].filter((k) => next.some((i) => i.key === k))),
          );
          setEditingKey(null);
        }
        return true;
      }
      case "select_all":
        select(items.filter((i) => !columnOf(index, i)).map((i) => i.key));
        return true;
      case "copy":
        copySelection(false);
        return true;
      case "cut":
        copySelection(true);
        return true;
      case "paste":
        // From the menu: the internal clipboard, or the system's text.
        if (clipboard) paste();
        else
          void navigator.clipboard
            ?.readText()
            .then((text) => {
              const dt = new DataTransfer();
              dt.setData("text/plain", text);
              paste(dt);
            })
            .catch(() => undefined);
        return true;
      case "duplicate":
        if (selection.size) pasteClip(copyItems(items, selection), null, false);
        return true;
      case "delete":
        deleteSelection();
        return true;
      case "front":
      case "back":
      case "forward":
      case "backward":
        change((prev) =>
          moveLayer(
            prev,
            selection,
            command === "front"
              ? "front"
              : command === "back"
                ? "back"
                : command,
          ),
        );
        return true;
      case "lock": {
        const lock = !selected.every((i) => i.style?.locked);
        patchStyle({ locked: lock });
        return true;
      }
      case "group": {
        const res = groupIntoColumn(items, selection, "");
        if (res) {
          change(() => res.items);
          select([res.key]);
        }
        return true;
      }
      case "ungroup":
        change((prev) => releaseFromColumns(prev, selection));
        return true;
      case "open":
        if (single) openItem(single);
        return true;
      case "edit":
        if (single) {
          if (single.kind === "bookmark" || single.kind === "board")
            openItem(single);
          else setEditingKey(single.key);
        }
        return true;
      case "download":
        if (downloadUrl) window.open(downloadUrl, "_blank", "noopener");
        return true;
      case "straighten":
        patchSelected((i) =>
          i.kind === "connector"
            ? { ...i, data: { ...i.data, curve: null } }
            : i,
        );
        return true;
      case "new_note":
        addCard("note", menuAt.current);
        return true;
      case "another": {
        if (
          !single ||
          single.kind === "connector" ||
          single.kind === "bookmark"
        )
          return true;
        const kind = single.kind;
        const entry = cardBodies[kind];
        const size = { width: single.width, height: entry.defaultSize.height };
        const key = addCard(
          kind === "board" ? "note" : kind,
          {
            x: single.x + single.width / 2,
            y: single.y + single.height + 24 + size.height / 2,
          },
          {
            size,
            data:
              kind === "note" ? { longForm: single.data?.longForm } : undefined,
          },
        );
        // Next to it in its column.
        const col = columnOf(index, single);
        if (col) {
          const at = (index.children.get(col.key) ?? []).indexOf(single) + 1;
          updateItems((prev) =>
            moveIntoColumn(prev, new Set([key]), col.key, at),
          );
        }
        return true;
      }
      case "fit":
        fitToContent();
        return true;
      case "zoom_in":
        zoomCentered(1.2);
        return true;
      case "zoom_out":
        zoomCentered(1 / 1.2);
        return true;
      case "zoom_reset":
        zoomCentered(1 / view.zoom);
        return true;
      case "shortcuts":
        setShortcutsOpen(true);
        return true;
      case "parent":
        if (crumbs.length > 1) void selectBoard(crumbs[crumbs.length - 2]!.id);
        return true;
    }
    return false;
  };

  const onSelectionAction = (action: SelectionAction) => {
    switch (action.type) {
      case "color":
        run({ color: action.color });
        return;
      case "hide": {
        const all = selected
          .filter((i) => i.kind === "bookmark")
          .every((i) => i.style?.hide?.[action.field]);
        patchSelected((i) =>
          i.kind === "bookmark"
            ? {
                ...i,
                style: {
                  ...i.style,
                  hide: { ...i.style?.hide, [action.field]: !all },
                },
              }
            : i,
        );
        return;
      }
      case "line":
        patchSelected((i) =>
          i.kind === "connector"
            ? { ...i, data: { ...i.data, ...action.patch } }
            : i,
        );
        return;
      case "layer":
        run(action.move);
        return;
      case "rotate":
        patchSelected((i) =>
          i.kind === "bookmark"
            ? {
                ...i,
                style: {
                  ...i.style,
                  rotation: (((i.style?.rotation ?? 0) + 15 + 180) % 360) - 180,
                },
              }
            : i,
        );
        return;
      case "deselect":
        setSelection(new Set());
        return;
      default:
        run(action.type);
    }
  };

  // ---- Gestures ----------------------------------------------------------------

  const menuAt = useRef<Point | null>(null);
  const interactions = useCanvasInteractions(surfaceRef, {
    items,
    index,
    view,
    selection,
    editingKey,
    readOnly: busy || !hydrated,
    setSelection: (keys) => setSelection(keys),
    setEditing: setEditingKey,
    updateItems,
    updateView,
    record: () => history.record(doc.latest.current.items),
    setFloating: (keys) => {
      doc.floating.current = keys;
    },
    setOverlay,
    duplicateInPlace,
    onDoubleClickCanvas: (p) => addCard("note", p),
    onDoubleClickItem: openItem,
    onMoveToBoard: (keys, canvasId) => void moveToBoard(keys, canvasId),
    onCreateLine: (fromKey, to) => addLine({ itemId: fromKey }, to),
    onContextMenu: (x, y) => {
      menuAt.current = clientToWorld(x, y);
      setMenu({ x, y });
    },
    currentCanvasId: boardId,
  });

  useCanvasShortcuts({
    enabled: hydrated,
    run,
    onPaste: (data) => paste(data),
    setSpaceHeld: interactions.setSpaceHeld,
  });

  // The canvas is where library bookmarks are dropped. A drop places the
  // bookmark (never a new one; the same one can be on many canvases).
  const dropRef = useRef<(id: string, x: number, y: number) => void>(
    () => undefined,
  );
  dropRef.current = (bookmarkId, x, y) => {
    const rect = surfaceRef.current!.getBoundingClientRect();
    // "Add to canvas" drops at the centre: find a free spot there.
    const centre =
      Math.abs(x - (rect.left + rect.width / 2)) < 2 &&
      Math.abs(y - (rect.top + rect.height / 2)) < 2;
    addBookmark(bookmarkId, centre ? null : clientToWorld(x, y));
  };
  const registerTarget = useCanvasDnd((s) => s.registerTarget);
  const dndOver = useCanvasDnd((s) => !!s.payload && s.overTarget);
  const dndPointer = useCanvasDnd((s) =>
    s.payload && s.overTarget ? s.pointer : null,
  );
  useEffect(() => {
    const element = surfaceRef.current;
    if (!hydrated || !element) return;
    const target = {
      element,
      onDrop: (p: { bookmarkId: string }, x: number, y: number) =>
        dropRef.current(p.bookmarkId, x, y),
    };
    registerTarget(target);
    return () => {
      if (useCanvasDnd.getState().target === target) registerTarget(null);
    };
  }, [hydrated, registerTarget]);
  const dndColumnLine = (() => {
    if (!dndPointer || !surfaceRef.current) return null;
    const p = clientToWorld(dndPointer.x, dndPointer.y);
    const col = columnAt(items, p, new Set());
    if (!col) return null;
    const slot = columnDropSlot(index, col, p.y, new Set());
    return { x: col.x + 8, y: slot.lineY, width: col.width - 16 };
  })();

  // ---- Card callbacks (stable, for memoized cards) ---------------------------

  const onCardChange = useCallback(
    (key: string, patch: CardPatch) =>
      change(
        (prev) =>
          prev.map((i) =>
            i.key === key
              ? {
                  ...i,
                  ...(patch.content !== undefined
                    ? { content: patch.content }
                    : {}),
                  ...(patch.data ? { data: patch.data } : {}),
                  ...(patch.style
                    ? { style: { ...i.style, ...patch.style } }
                    : {}),
                }
              : i,
          ),
        `edit:${key}`,
      ),
    [change],
  );
  // Notes, to-dos and tables fit their content: they grow as it grows and
  // shrink back to their default height. Once the user sets a height by hand
  // (style.fixedHeight) they only grow, so content is never cut off.
  const onRequestHeight = useCallback(
    (key: string, h: number) =>
      updateItems((prev) =>
        prev.map((i) => {
          if (i.key !== key || i.kind === "connector") return i;
          const entry = cardBodies[i.kind];
          if (!entry.autoHeight) return i;
          const min = i.style?.fixedHeight
            ? i.height
            : entry.defaultSize.height;
          const height = Math.max(min, Math.ceil(h));
          return Math.abs(i.height - height) > 1 ? { ...i, height } : i;
        }),
      ),
    [updateItems],
  );
  const exitEdit = useCallback(() => setEditingKey(null), []);
  const onLabelChange = useCallback(
    (key: string, label: string) =>
      change(
        (prev) =>
          prev.map((i) =>
            i.key === key ? { ...i, data: { ...connectorData(i), label } } : i,
          ),
        `label:${key}`,
      ),
    [change],
  );

  // ---- Canvas management ---------------------------------------------------

  const refreshBoards = () =>
    queryClient.invalidateQueries({ queryKey: api.canvases.list.queryKey() });
  const fail = (e: unknown) =>
    toast({
      variant: "destructive",
      description: (e as Error).message || t("common.something_went_wrong"),
    });

  const createCanvas = async (name: string) => {
    try {
      const row = await createMutation.mutateAsync({ name });
      await refreshBoards();
      setCreateOpen(false);
      if (row) await selectBoard(row.id);
    } catch (e) {
      fail(e);
    }
  };
  const renameCanvas = async (name: string) => {
    if (!boardId) return;
    try {
      await renameMutation.mutateAsync({ canvasId: boardId, name });
      await refreshBoards();
      void crumbsQ.refetch();
      setRenameOpen(false);
    } catch (e) {
      fail(e);
    }
  };
  const duplicateCanvas = async () => {
    if (!board) return;
    try {
      if (!(await queue.settle())) return;
      const row = await duplicateMutation.mutateAsync({
        canvasId: board.id,
        name: t("canvases.copy_name", { name: board.name }).slice(0, 100),
      });
      await refreshBoards();
      await selectBoard(row.id);
    } catch (e) {
      fail(e);
    }
  };
  const deleteCanvas = async () => {
    if (!boardId) return;
    const parent = crumbs.length > 1 ? crumbs[crumbs.length - 2]!.id : null;
    try {
      queue.reset();
      await deleteMutation.mutateAsync({ canvasId: boardId });
      setDeleteOpen(false);
      doc.unload();
      await refreshBoards();
      router.replace(parent ? `${pathname}?canvas=${parent}` : pathname);
    } catch (e) {
      fail(e);
    }
  };

  const nameDialogs = (
    <>
      <CanvasNameDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t("canvases.new_canvas")}
        submitLabel={t("actions.create")}
        pending={createMutation.isPending}
        onSubmit={createCanvas}
      />
      <CanvasNameDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title={t("canvases.rename_canvas")}
        submitLabel={t("actions.save")}
        initialName={board?.name}
        pending={renameMutation.isPending}
        onSubmit={renameCanvas}
      />
      <CanvasNameDialog
        open={!!boardDialog}
        onOpenChange={(open) => !open && setBoardDialog(null)}
        title={t("canvases.new_board")}
        submitLabel={t("actions.create")}
        initialName={t("canvases.untitled_board")}
        pending={createMutation.isPending}
        onSubmit={(name) => createBoardCard(name, boardDialog?.at ?? null)}
      />
    </>
  );

  // ---- Render --------------------------------------------------------------

  const pageHeight =
    "h-[calc(100dvh-10rem)] min-h-[360px] sm:h-[calc(100dvh-6.5rem-2px)]";

  if (boardsQ.isSuccess && !boards?.length) {
    return (
      <div className={cn("flex items-center justify-center", pageHeight)}>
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

  const status = doc.status;
  const statusLabel =
    status === "saving"
      ? t("canvases.saving")
      : status === "saved"
        ? t("canvases.saved")
        : status === "error"
          ? t("canvases.save_failed")
          : status === "conflict"
            ? doc.recovered
              ? t("canvases.recovered_changes")
              : t("canvases.conflict")
            : "";

  const lines = items.filter((i) => i.kind === "connector");
  const cards = renderOrder(items, index);
  const lineHandleKey =
    single && single.kind !== "connector" && !editingKey ? single.key : null;

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", pageHeight)}>
      <CanvasHeader
        roots={roots}
        rootId={rootId}
        crumbs={crumbs.slice(1)}
        boardId={boardId}
        switching={switching}
        dropCrumbId={overlay.dropCrumbId}
        status={status}
        statusLabel={statusLabel}
        resolving={doc.resolving}
        onSelect={(id) => void selectBoard(id)}
        onRename={() => setRenameOpen(true)}
        onDuplicate={() => void duplicateCanvas()}
        onDelete={() => setDeleteOpen(true)}
        onCreate={() => setCreateOpen(true)}
        onRetry={() => void queue.flush()}
        onResolve={(action) => void doc.resolveConflict(action)}
        onShortcuts={() => setShortcutsOpen(true)}
      />

      <div className="flex min-h-0 min-w-0 flex-1">
        <div
          ref={surfaceRef}
          className={cn(
            "relative min-w-0 flex-1 touch-none select-none overflow-hidden rounded-xl border bg-muted/40",
            "motion-safe:transition-[box-shadow] motion-safe:duration-150",
            "[&[data-gesture]_iframe]:pointer-events-none",
            interactions.spaceHeld &&
              "cursor-grab [&_iframe]:pointer-events-none",
            dndOver &&
              "ring-2 ring-primary ring-offset-2 ring-offset-background",
          )}
          {...interactions.handlers}
          onPointerMove={(e) => {
            if (surfaceRef.current)
              lastPointer.current = clientToWorld(e.clientX, e.clientY);
            interactions.handlers.onPointerMove(e);
          }}
          onPointerLeave={() => {
            lastPointer.current = null;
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
            <CanvasCardContext.Provider value={cardContext}>
              <div
                className="absolute left-0 top-0 origin-top-left"
                style={{
                  transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
                }}
              >
                <CanvasConnectorLayer
                  lines={lines}
                  index={index}
                  selected={selection}
                  editingKey={editingKey}
                  zoom={view.zoom}
                  preview={overlay.connect}
                  onLabelChange={onLabelChange}
                  onExitEdit={exitEdit}
                />
                {cards.map((item) => (
                  <CanvasItemView
                    key={item.key}
                    item={item}
                    selected={selection.has(item.key)}
                    editing={editingKey === item.key}
                    lifted={overlay.lifted.has(item.key)}
                    dropTarget={
                      overlay.dropBoardKey === item.key ||
                      overlay.connect?.targetKey === item.key
                    }
                    inColumn={!!columnOf(index, item)}
                    showLineHandle={lineHandleKey === item.key}
                    childCount={
                      item.kind === "column"
                        ? (index.children.get(item.key)?.length ?? 0)
                        : undefined
                    }
                    zoom={view.zoom}
                    readOnly={busy}
                    onChange={onCardChange}
                    onExitEdit={exitEdit}
                    onRequestHeight={onRequestHeight}
                  />
                ))}
                {(overlay.dropLine ?? dndColumnLine) && (
                  <div
                    className="pointer-events-none absolute rounded-full bg-primary"
                    style={{
                      left: (overlay.dropLine ?? dndColumnLine)!.x,
                      top:
                        (overlay.dropLine ?? dndColumnLine)!.y -
                        1.5 / view.zoom,
                      width: (overlay.dropLine ?? dndColumnLine)!.width,
                      height: 3 / view.zoom,
                    }}
                  />
                )}
                {overlay.marquee && (
                  <div
                    className="pointer-events-none absolute rounded-sm border border-primary bg-primary/10"
                    style={{
                      left: overlay.marquee.x,
                      top: overlay.marquee.y,
                      width: overlay.marquee.width,
                      height: overlay.marquee.height,
                      borderWidth: 1 / view.zoom,
                    }}
                  />
                )}
              </div>
            </CanvasCardContext.Provider>
          )}

          {hydrated && items.length === 0 && (
            <p className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto max-w-sm -translate-y-1/2 px-6 text-center text-sm text-muted-foreground">
              {t("canvases.empty_canvas_hint")}
            </p>
          )}
          {doc.boardQ.isError && (
            <p className="absolute inset-x-0 top-1/2 text-center text-sm text-destructive">
              {doc.boardQ.error.message}
            </p>
          )}
          {dndOver && (
            <div className="pointer-events-none absolute inset-x-0 top-3 z-20 mx-auto w-fit rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground shadow motion-safe:animate-in motion-safe:fade-in">
              {t("canvases.drop_to_place")}
            </div>
          )}

          <CanvasToolbar
            tools={tools}
            disabled={!hydrated || busy}
            selection={selected}
            onCreate={createTool}
            onAction={onSelectionAction}
            isOverCanvas={(x, y) => {
              const r = surfaceRef.current?.getBoundingClientRect();
              const el = document.elementFromPoint(x, y);
              return (
                !!r &&
                x >= r.left &&
                x <= r.right &&
                y >= r.top &&
                y <= r.bottom &&
                !el?.closest("[data-canvas-ui]")
              );
            }}
          />

          <div
            data-canvas-ui
            className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-full border bg-background/90 p-1 shadow-lg backdrop-blur sm:bottom-4 sm:right-4 sm:top-auto"
          >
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
              className="hidden size-8 rounded-full sm:inline-flex"
              aria-label={t("canvases.fit_to_content")}
              title={t("canvases.fit_to_content")}
              onClick={fitToContent}
            >
              <Maximize className="size-4" />
            </Button>
          </div>
          {busy && (
            <div className="absolute inset-0 z-30 cursor-wait bg-background/30" />
          )}
        </div>

        <BookmarkLibraryPanel onCanvasBookmarkIds={onCanvas} />
      </div>

      <input
        ref={uploadRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) void uploadFiles(files, uploadAt.current);
        }}
      />
      <CanvasContextMenu
        at={menu}
        selection={selected}
        canPaste={
          !!clipboard || typeof navigator.clipboard?.readText === "function"
        }
        downloadable={!!downloadUrl}
        onClose={() => setMenu(null)}
        onCommand={(command) => {
          setMenu(null);
          run(command);
        }}
      />
      <BookmarkPickerDialog
        open={picker.open}
        onOpenChange={(open) => setPicker((p) => ({ ...p, open }))}
        onPick={(id) => {
          addBookmark(id, picker.at);
          setPicker({ open: false, at: null });
        }}
        onCanvas={onCanvas}
      />
      <CanvasShortcutsSheet
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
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
            onClick={deleteCanvas}
          >
            {t("actions.delete")}
          </ActionButton>
        )}
      />
    </div>
  );
}
