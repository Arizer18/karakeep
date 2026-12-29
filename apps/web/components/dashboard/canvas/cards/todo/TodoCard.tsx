"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Check, GripVertical, Plus, X } from "lucide-react";

import type { CardBodyProps, TodoData } from "../types";
import AutoTextarea from "../AutoTextarea";
import { cardBackgroundClass, resolveCardColor } from "../cardColors";
import { useCardDraft, useReportHeight } from "../useCardDraft";
import {
  addTodoItem,
  moveTodoItem,
  normaliseTodo,
  removeTodoItem,
  setTodoTitle,
  todoToPlainText,
  updateTodoItem,
} from "./todoOps";

const NEW_ITEM = "__new__";

function caretOnFirstLine(el: HTMLTextAreaElement) {
  return !el.value.slice(0, el.selectionStart).includes("\n");
}
function caretOnLastLine(el: HTMLTextAreaElement) {
  return !el.value.slice(el.selectionEnd).includes("\n");
}

export default function TodoCard({
  data,
  style,
  editing,
  readOnly,
  onChange,
  onRequestHeight,
  onExitEdit,
}: CardBodyProps<TodoData>) {
  const { t } = useTranslation();
  const normalised = useMemo(() => normaliseTodo(data), [data]);
  const canEdit = editing && !readOnly;
  const [todo, setTodo] = useCardDraft(normalised, editing, (next) =>
    onChange({ data: next, content: todoToPlainText(next) }),
  );
  const [newText, setNewText] = useState("");
  const measureRef = useRef<HTMLDivElement>(null);
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  type FocusAt = "start" | "end" | number;
  const pendingFocus = useRef<{ id: string; at: FocusAt } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const color = resolveCardColor(style.color);

  useReportHeight(measureRef, onRequestHeight);

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    const el = inputs.current.get(target.id);
    if (!el) return;
    pendingFocus.current = null;
    el.focus({ preventScroll: true });
    const pos =
      target.at === "start"
        ? 0
        : target.at === "end"
          ? el.value.length
          : target.at;
    el.setSelectionRange(pos, pos);
  });

  // Entering edit mode focuses the field for a new item.
  useLayoutEffect(() => {
    if (canEdit) pendingFocus.current = { id: NEW_ITEM, at: "end" };
  }, [canEdit]);

  const focus = (id: string, at: FocusAt = "end") => {
    pendingFocus.current = { id, at };
  };

  const refFor = (id: string) => (el: HTMLTextAreaElement | null) => {
    if (el) inputs.current.set(id, el);
    else inputs.current.delete(id);
  };

  const onItemKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    index: number,
  ) => {
    const item = todo.items[index];
    const el = e.currentTarget;
    if (e.key === "Escape") {
      e.preventDefault();
      onExitEdit();
    } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // Split at the caret, like a text editor.
      const before = el.value.slice(0, el.selectionStart);
      const after = el.value.slice(el.selectionEnd);
      const updated = updateTodoItem(todo, item.id, { text: before });
      const { data: next, id } = addTodoItem(updated, index, after);
      setTodo(next);
      if (id) focus(id, "start");
    } else if (
      e.key === "Backspace" &&
      el.selectionStart === 0 &&
      el.selectionEnd === 0
    ) {
      e.preventDefault();
      if (index === 0 && item.text) return;
      const prev = todo.items[index - 1];
      let next = removeTodoItem(todo, item.id);
      if (prev) {
        next = updateTodoItem(next, prev.id, { text: prev.text + item.text });
        // The caret goes where the two texts join.
        focus(prev.id, prev.text.length);
      } else {
        focus(todo.items[1]?.id ?? NEW_ITEM, "start");
      }
      setTodo(next);
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const to = e.key === "ArrowUp" ? index - 1 : index + 1;
      if (to < 0 || to >= todo.items.length) return;
      setTodo(moveTodoItem(todo, index, to));
      focus(item.id, "end");
    } else if (e.key === "ArrowUp" && caretOnFirstLine(el) && index > 0) {
      e.preventDefault();
      inputs.current.get(todo.items[index - 1].id)?.focus();
    } else if (e.key === "ArrowDown" && caretOnLastLine(el)) {
      e.preventDefault();
      inputs.current.get(todo.items[index + 1]?.id ?? NEW_ITEM)?.focus();
    }
  };

  const onNewKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onExitEdit();
    } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!newText.trim()) return;
      setTodo(addTodoItem(todo, todo.items.length - 1, newText).data);
      setNewText("");
      focus(NEW_ITEM);
    } else if (
      (e.key === "ArrowUp" ||
        (e.key === "Backspace" && !e.currentTarget.value)) &&
      todo.items.length
    ) {
      e.preventDefault();
      inputs.current.get(todo.items[todo.items.length - 1].id)?.focus();
    }
  };

  // Reorder by dragging the handle: the item moves as the pointer passes
  // the middle of its neighbours.
  const startDrag = (e: React.PointerEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget as HTMLElement;
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone (or synthetic); events still arrive.
    }
    setDragId(id);
    let current = todo;
    const onMove = (ev: PointerEvent) => {
      const from = current.items.findIndex((i) => i.id === id);
      let to = 0;
      current.items.forEach((i, index) => {
        const rect = inputs.current
          .get(i.id)
          ?.closest("li")
          ?.getBoundingClientRect();
        if (rect && ev.clientY > rect.top + rect.height / 2) to = index;
      });
      if (
        ev.clientY <
        (inputs.current.get(current.items[0].id)?.getBoundingClientRect().top ??
          0)
      )
        to = 0;
      if (to !== from) {
        current = moveTodoItem(current, from, to);
        setTodo(current);
      }
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      setDragId(null);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };

  const showTitle = canEdit || !!todo.title;

  return (
    <div
      data-card-body="todo"
      className={cn("size-full overflow-hidden", cardBackgroundClass(color))}
      onPointerDown={(e) => canEdit && e.stopPropagation()}
      onDoubleClick={(e) => canEdit && e.stopPropagation()}
    >
      <div ref={measureRef} className="px-3 py-2.5 text-sm">
        {showTitle &&
          (canEdit ? (
            <AutoTextarea
              ref={refFor("__title__")}
              value={todo.title ?? ""}
              maxLength={1000}
              placeholder={t("canvases.cards.todo_title")}
              aria-label={t("canvases.cards.todo_title")}
              className="mb-1 px-1 font-semibold"
              onChange={(e) => setTodo(setTodoTitle(todo, e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Escape") onExitEdit();
                if (e.key === "Enter") {
                  e.preventDefault();
                  inputs.current.get(todo.items[0]?.id ?? NEW_ITEM)?.focus();
                }
              }}
            />
          ) : (
            <div className="mb-1 whitespace-pre-wrap break-words px-1 font-semibold">
              {todo.title}
            </div>
          ))}
        <ul className="flex flex-col">
          {todo.items.map((item, index) => (
            <li
              key={item.id}
              className={cn(
                "group/todo flex items-start gap-1 rounded-md py-0.5",
                dragId === item.id && "bg-black/5 shadow-sm dark:bg-white/10",
              )}
            >
              {canEdit && (
                <span
                  aria-hidden
                  className="mt-0.5 flex h-5 w-3 shrink-0 cursor-grab touch-none items-center justify-center opacity-0 transition-opacity active:cursor-grabbing group-hover/todo:opacity-50 [@media(pointer:coarse)]:opacity-50"
                  onPointerDown={(e) => startDrag(e, item.id)}
                >
                  <GripVertical className="size-3.5" />
                </span>
              )}
              <button
                type="button"
                role="checkbox"
                aria-checked={item.done}
                aria-label={item.text || t("canvases.cards.todo_item")}
                disabled={readOnly}
                data-card-interactive
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={() =>
                  setTodo(updateTodoItem(todo, item.id, { done: !item.done }))
                }
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border border-black/40 transition-colors dark:border-white/50",
                  item.done &&
                    "border-transparent bg-primary text-primary-foreground",
                )}
              >
                {item.done && <Check className="size-3" strokeWidth={3} />}
              </button>
              {canEdit ? (
                <AutoTextarea
                  ref={refFor(item.id)}
                  value={item.text}
                  maxLength={1000}
                  aria-label={t("canvases.cards.todo_item")}
                  className={cn(
                    "min-w-0 flex-1 px-1 leading-5",
                    item.done && "line-through opacity-60",
                  )}
                  onChange={(e) =>
                    setTodo(
                      updateTodoItem(todo, item.id, { text: e.target.value }),
                    )
                  }
                  onKeyDown={(e) => onItemKeyDown(e, index)}
                />
              ) : (
                <span
                  className={cn(
                    "min-w-0 flex-1 whitespace-pre-wrap break-words px-1 leading-5",
                    item.done && "line-through opacity-60",
                  )}
                >
                  {item.text}
                </span>
              )}
              {canEdit && (
                <button
                  type="button"
                  aria-label={t("canvases.cards.remove_item")}
                  title={t("canvases.cards.remove_item")}
                  className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded opacity-0 transition-opacity hover:bg-black/10 focus-visible:opacity-100 group-focus-within/todo:opacity-60 group-hover/todo:opacity-60 dark:hover:bg-white/10 [@media(pointer:coarse)]:opacity-60"
                  onClick={() => setTodo(removeTodoItem(todo, item.id))}
                >
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {canEdit ? (
          <div className="flex items-start gap-1 py-0.5">
            <span className="w-3 shrink-0" />
            <Plus className="mt-0.5 size-4 shrink-0 opacity-40" />
            <AutoTextarea
              ref={refFor(NEW_ITEM)}
              value={newText}
              maxLength={1000}
              placeholder={t("canvases.cards.add_item")}
              aria-label={t("canvases.cards.add_item")}
              className="min-w-0 flex-1 px-1 leading-5"
              onChange={(e) => setNewText(e.target.value)}
              onKeyDown={onNewKeyDown}
              onBlur={() => {
                // Keep what was typed when the field loses focus.
                if (!newText.trim()) return;
                setTodo(addTodoItem(todo, todo.items.length - 1, newText).data);
                setNewText("");
              }}
            />
          </div>
        ) : (
          todo.items.length === 0 &&
          !todo.title && (
            <div className="px-1 opacity-50">
              {t("canvases.cards.empty_todo")}
            </div>
          )
        )}
      </div>
    </div>
  );
}
