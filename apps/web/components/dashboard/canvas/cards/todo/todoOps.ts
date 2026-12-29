import type { TodoData, TodoItem } from "../types";
import { capContent } from "../types";
import { newLocalId } from "../useCardDraft";

export const MAX_TODO_ITEMS = 200;
export const MAX_TODO_TEXT = 1000;

/** Data from storage, made safe to render (missing or malformed fields). */
export function normaliseTodo(data: Partial<TodoData> | undefined): TodoData {
  const items = Array.isArray(data?.items) ? data.items : [];
  return {
    ...(typeof data?.title === "string" ? { title: data.title } : {}),
    items: items
      .filter((i): i is TodoItem => !!i && typeof i === "object")
      .map((i) => ({
        id: typeof i.id === "string" && i.id ? i.id : newLocalId(),
        text: typeof i.text === "string" ? i.text : "",
        done: !!i.done,
      })),
  };
}

export function addTodoItem(
  data: TodoData,
  afterIndex: number,
  text = "",
): { data: TodoData; id: string | null } {
  if (data.items.length >= MAX_TODO_ITEMS) return { data, id: null };
  const item: TodoItem = {
    id: newLocalId(),
    text: text.slice(0, MAX_TODO_TEXT),
    done: false,
  };
  const items = [...data.items];
  items.splice(Math.max(0, Math.min(afterIndex + 1, items.length)), 0, item);
  return { data: { ...data, items }, id: item.id };
}

export function removeTodoItem(data: TodoData, id: string): TodoData {
  return { ...data, items: data.items.filter((i) => i.id !== id) };
}

export function updateTodoItem(
  data: TodoData,
  id: string,
  patch: Partial<Omit<TodoItem, "id">>,
): TodoData {
  return {
    ...data,
    items: data.items.map((i) =>
      i.id === id
        ? {
            ...i,
            ...patch,
            ...(patch.text !== undefined
              ? { text: patch.text.slice(0, MAX_TODO_TEXT) }
              : {}),
          }
        : i,
    ),
  };
}

export function moveTodoItem(
  data: TodoData,
  from: number,
  to: number,
): TodoData {
  if (from === to || from < 0 || from >= data.items.length) return data;
  const items = [...data.items];
  const [item] = items.splice(from, 1);
  items.splice(Math.max(0, Math.min(to, items.length)), 0, item);
  return { ...data, items };
}

export function setTodoTitle(data: TodoData, title: string): TodoData {
  const { title: _old, ...rest } = data;
  const text = title.slice(0, MAX_TODO_TEXT);
  return text ? { ...rest, title: text } : rest;
}

/** Text for `content`: searchable, and readable by old clients. */
export function todoToPlainText(data: TodoData | undefined) {
  const todo = normaliseTodo(data);
  const lines = todo.items
    .filter((i) => i.text.trim())
    .map((i) => `${i.done ? "[x]" : "[ ]"} ${i.text}`);
  if (todo.title?.trim()) lines.unshift(todo.title.trim());
  return capContent(lines.join("\n"));
}
