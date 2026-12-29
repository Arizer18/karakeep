"use client";

import { useEffect, useRef } from "react";

import type { CanvasCommand } from "./CanvasContextMenu";

export type ShortcutCommand =
  | CanvasCommand
  | "undo"
  | "redo"
  | "another"
  | "escape"
  | "zoom_in"
  | "zoom_out"
  | "zoom_reset"
  | "parent"
  | { nudge: { dx: number; dy: number } };

/** Typing somewhere: page shortcuts stay out of the way. */
export function isTyping(target: EventTarget | null) {
  const el = target instanceof HTMLElement ? target : null;
  return (
    !!el &&
    (el.isContentEditable ||
      !!el.closest(
        "input,textarea,select,[contenteditable=true],[data-card-body]",
      ))
  );
}

/**
 * Canvas keyboard shortcuts and paste. Skipped while typing, in dialogs, and
 * for events something else already handled. (`/` belongs to the library's
 * search; the shortcuts sheet is `?`.)
 */
export function useCanvasShortcuts({
  enabled,
  run,
  onPaste,
  setSpaceHeld,
}: {
  enabled: boolean;
  run: (command: ShortcutCommand) => boolean | void;
  onPaste: (data: DataTransfer) => void;
  setSpaceHeld: (held: boolean) => void;
}) {
  const ref = useRef({ run, onPaste, setSpaceHeld });
  ref.current = { run, onPaste, setSpaceHeld };

  useEffect(() => {
    if (!enabled) return;
    const blocked = (e: Event) =>
      e.defaultPrevented ||
      isTyping(e.target) ||
      isTyping(document.activeElement) ||
      !!document.querySelector("[role=dialog],[role=alertdialog]");

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !document.querySelector("[role=dialog]")
      ) {
        // Escape also leaves editing, from inside the card.
        if (ref.current.run("escape")) e.preventDefault();
        return;
      }
      if (blocked(e)) return;
      const { run } = ref.current;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const go = (command: ShortcutCommand) => {
        e.preventDefault();
        run(command);
      };
      if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) ref.current.setSpaceHeld(true);
        return;
      }
      if (mod) {
        if (key === "z") return go(e.shiftKey ? "redo" : "undo");
        if (key === "y") return go("redo");
        if (key === "a") return go("select_all");
        if (key === "c" && !e.shiftKey) return go("copy");
        if (key === "x" && !e.shiftKey) return go("cut");
        if (key === "d") return go("duplicate");
        if (key === "u") return go("parent");
        if (e.key === "Enter") return go("another");
        if (e.shiftKey && e.key === "ArrowUp") return go("forward");
        if (e.shiftKey && e.key === "ArrowDown") return go("backward");
        if (e.key === "=" || e.key === "+") return go("zoom_in");
        if (e.key === "-") return go("zoom_out");
        if (e.key === "0") return go("zoom_reset");
        return; // ⌘V goes to the paste event.
      }
      if (e.altKey) return;
      if (e.key === "Delete" || e.key === "Backspace") return go("delete");
      if (e.key === "Enter") return go("edit");
      if (e.key === "?") return go("shortcuts");
      if (key === "z") return go("fit");
      if (e.key === "=" || e.key === "+") return go("zoom_in");
      if (e.key === "-") return go("zoom_out");
      const step = e.shiftKey ? 10 : 1;
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const arrow = arrows[e.key];
      if (arrow) go({ nudge: { dx: arrow[0], dy: arrow[1] } });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") ref.current.setSpaceHeld(false);
    };
    const onBlur = () => ref.current.setSpaceHeld(false);
    const onPaste = (e: ClipboardEvent) => {
      if (blocked(e) || !e.clipboardData) return;
      e.preventDefault();
      ref.current.onPaste(e.clipboardData);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("paste", onPaste);
    };
  }, [enabled]);
}
