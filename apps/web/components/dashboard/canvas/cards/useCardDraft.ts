import { useCallback, useEffect, useRef, useState } from "react";

function sameJson(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * A card body's own copy of its data. Edits go into the draft first, then to
 * `onChange`, so typing never waits for (or is reset by) a parent re-render.
 * Data from the parent replaces the draft only while not editing (undo, a
 * reload after a conflict, another tab), and only when it actually differs.
 */
export function useCardDraft<D>(
  data: D,
  editing: boolean,
  emit: (next: D) => void,
): [D, (next: D) => void] {
  const [draft, setDraft] = useState(data);
  const draftRef = useRef(draft);
  const emitRef = useRef(emit);
  emitRef.current = emit;

  useEffect(() => {
    if (editing) return;
    if (sameJson(data, draftRef.current)) return;
    draftRef.current = data;
    setDraft(data);
  }, [data, editing]);

  const update = useCallback((next: D) => {
    draftRef.current = next;
    setDraft(next);
    emitRef.current(next);
  }, []);

  return [draft, update];
}

/** Reports the natural height of `ref`'s element whenever it changes. */
export function useReportHeight(
  ref: React.RefObject<HTMLElement | null>,
  onRequestHeight: ((h: number) => void) | undefined,
) {
  const callbackRef = useRef(onRequestHeight);
  callbackRef.current = onRequestHeight;
  const hasCallback = !!onRequestHeight;

  useEffect(() => {
    const el = ref.current;
    if (!el || !hasCallback) return;
    let last = -1;
    const report = () => {
      const h = Math.ceil(el.offsetHeight);
      if (h === last) return;
      last = h;
      callbackRef.current?.(h);
    };
    report();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(report);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, hasCallback]);
}

let idCounter = 0;
/** Short ids for todo items: unique within a card, compact in storage. */
export function newLocalId() {
  idCounter = (idCounter + 1) % 1296;
  return (
    Date.now().toString(36).slice(-5) +
    idCounter.toString(36).padStart(2, "0") +
    Math.floor(Math.random() * 1296)
      .toString(36)
      .padStart(2, "0")
  );
}
