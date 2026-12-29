import { useLayoutEffect, useState } from "react";

/** Follows `anchor` on screen (the canvas pans and zooms under it). */
export function useFloatingPosition(
  anchor: React.RefObject<HTMLElement | null> | undefined,
  bar: React.RefObject<HTMLElement | null>,
) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    let frame = 0;
    let last = "";
    const tick = () => {
      const a = anchor.current?.getBoundingClientRect();
      const b = bar.current?.getBoundingClientRect();
      if (a && b) {
        const gap = 8;
        let top = a.top - b.height - gap;
        if (top < gap) top = Math.min(a.bottom + gap, innerHeight - b.height);
        const left = Math.max(
          gap,
          Math.min(a.left, innerWidth - b.width - gap),
        );
        const key = `${Math.round(top)},${Math.round(left)}`;
        if (key !== last) {
          last = key;
          setPos({ top: Math.round(top), left: Math.round(left) });
        }
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [anchor, bar]);
  return pos;
}
