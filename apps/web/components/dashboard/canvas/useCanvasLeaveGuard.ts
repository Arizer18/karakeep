import { useEffect } from "react";

import type { CanvasSaveQueue } from "./canvasSaveQueue";

/**
 * Don't lose the last edits when leaving the page. The browser asks first
 * while item edits aren't on the server (pending, being sent, or failed and
 * waiting for a retry); viewport changes don't count. Once the page is hidden
 * or unloads, pending edits are sent with keepalive so the request outlives
 * it. Unmounting (in-app navigation) saves the normal way.
 */
export function useCanvasLeaveGuard(
  queue: Pick<CanvasSaveQueue, "flush" | "hasUnsavedItems">,
) {
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (queue.hasUnsavedItems()) e.preventDefault();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") void queue.flush("hidden");
    };
    const onPageHide = () => void queue.flush("unload");
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      void queue.flush();
    };
  }, [queue]);
}
