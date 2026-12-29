"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { useTranslation } from "@/lib/i18n/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "@karakeep/shared-react/trpc";

import type { View } from "./canvasGeometry";
import type { CanvasLatest, CanvasSaveHandlers } from "./canvasSaveQueue";
import type { CanvasItem, CanvasItemKind } from "./canvasTypes";
import { itemsToLoad, takeCanvasDraft, writeCanvasDraft } from "./canvasDrafts";
import { sendKeepaliveSave } from "./canvasKeepaliveSave";
import { newKey } from "./canvasItemOps";
import { layoutItems } from "./canvasLayout";
import { createCanvasSaveQueue } from "./canvasSaveQueue";
import { useCanvasLeaveGuard } from "./useCanvasLeaveGuard";

const SAVE_DELAY_MS = 600;

export type SaveStatus = "idle" | "saving" | "saved" | "error" | "conflict";

export function toCanvasItems(
  rows: {
    id: string;
    bookmarkId: string | null;
    kind: CanvasItemKind;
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

/**
 * One canvas's items and viewport, loaded once per canvas and autosaved
 * through the serialized save queue (versions, conflicts, drafts, keepalive).
 */
export function useCanvasDocument(
  boardId: string,
  {
    switching,
    onReplaced,
  }: {
    // Leaving this canvas: don't reload it from (stale) cache meanwhile.
    switching: boolean;
    // The items were replaced from the server or a draft (not by an edit).
    onReplaced: () => void;
  },
) {
  const { t } = useTranslation();
  const api = useTRPC();
  const queryClient = useQueryClient();
  const saveMutation = useMutation(api.canvases.save.mutationOptions());
  const saveViewportMutation = useMutation(
    api.canvases.saveViewport.mutationOptions(),
  );

  const [items, setItems] = useState<CanvasItem[]>([]);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const [hydratedFor, setHydratedFor] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  // The conflict is about edits recovered from a closed tab, not a live one.
  const [recovered, setRecovered] = useState(false);
  const [resolving, setResolving] = useState(false);
  // Identifies this tab's local drafts.
  const [tabId] = useState(newKey);
  // Cards being dragged keep their own position in the layout.
  const floating = useRef<ReadonlySet<string>>(new Set());

  // Latest state for callbacks that outlive a render (timers, unmount, wheel).
  const latest = useRef({ boardId, items, view });
  latest.current = { boardId, items, view };
  const onReplacedRef = useRef(onReplaced);
  onReplacedRef.current = onReplaced;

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
      setItems(layoutItems(adopted));
      onReplacedRef.current();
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
      // Item counts on board cards.
      void queryClient.invalidateQueries({
        queryKey: api.canvases.list.queryKey(),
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
      switching
    ) {
      return;
    }
    // Edits a closed tab couldn't confirm come back as local edits.
    const { items: loaded, restored } = itemsToLoad(
      { version: data.canvas.version, items: toCanvasItems(data.items) },
      takeCanvasDraft(window.localStorage, boardId),
    );
    setItems(layoutItems(loaded));
    setView({
      x: data.canvas.viewportX,
      y: data.canvas.viewportY,
      zoom: data.canvas.zoom,
    });
    onReplacedRef.current();
    queue.reset(data.canvas.version, restored);
    setRecovered(!!restored && queue.isConflict());
    setStatus(queue.isConflict() ? "conflict" : "idle");
    setHydratedFor(boardId);
  }, [boardId, boardQ.data, boardQ.isFetching, hydratedFor, queue, switching]);

  const hydrated = !!boardId && hydratedFor === boardId;

  // Debounced autosave.
  useEffect(() => {
    if (!hydrated || !queue.isDirty()) return;
    const timer = window.setTimeout(() => void queue.flush(), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [hydrated, items, view, queue]);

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
      setItems((prev) => layoutItems(fn(prev), floating.current));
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

  return {
    items,
    view,
    latest,
    floating,
    hydrated,
    status,
    recovered,
    resolving,
    queue,
    boardQ,
    updateItems,
    updateView,
    resolveConflict,
    /** Forget the loaded canvas (before switching or after deleting it). */
    unload: () => setHydratedFor(null),
  };
}

export type CanvasDocument = ReturnType<typeof useCanvasDocument>;
