import { describe, expect, it } from "vitest";

import type { TodoData } from "../types";
import {
  addTodoItem,
  MAX_TODO_ITEMS,
  moveTodoItem,
  normaliseTodo,
  removeTodoItem,
  setTodoTitle,
  todoToPlainText,
  updateTodoItem,
} from "./todoOps";

const base: TodoData = {
  items: [
    { id: "a", text: "one", done: false },
    { id: "b", text: "two", done: true },
    { id: "c", text: "three", done: false },
  ],
};
const texts = (d: TodoData) => d.items.map((i) => i.text);

describe("todo operations", () => {
  it("adds an item after the given index with a fresh id", () => {
    const { data, id } = addTodoItem(base, 0, "new");
    expect(texts(data)).toEqual(["one", "new", "two", "three"]);
    expect(id).toBeTruthy();
    expect(new Set(data.items.map((i) => i.id)).size).toBe(4);
    expect(texts(addTodoItem(base, -1).data)[0]).toBe("");
    expect(texts(addTodoItem(base, 99, "end").data).at(-1)).toBe("end");
  });

  it("stops adding at the item limit", () => {
    const full: TodoData = {
      items: Array.from({ length: MAX_TODO_ITEMS }, (_, i) => ({
        id: `${i}`,
        text: "",
        done: false,
      })),
    };
    expect(addTodoItem(full, 0)).toEqual({ data: full, id: null });
  });

  it("removes, toggles and edits items without touching the others", () => {
    expect(texts(removeTodoItem(base, "b"))).toEqual(["one", "three"]);
    const toggled = updateTodoItem(base, "a", { done: true });
    expect(toggled.items[0].done).toBe(true);
    expect(toggled.items[1]).toBe(base.items[1]);
    expect(
      updateTodoItem(base, "c", { text: "x".repeat(5000) }).items[2].text,
    ).toHaveLength(1000);
  });

  it("reorders items", () => {
    expect(texts(moveTodoItem(base, 0, 2))).toEqual(["two", "three", "one"]);
    expect(texts(moveTodoItem(base, 2, 0))).toEqual(["three", "one", "two"]);
    expect(moveTodoItem(base, 1, 1)).toBe(base);
    expect(moveTodoItem(base, 7, 0)).toBe(base);
  });

  it("sets and clears the optional title", () => {
    expect(setTodoTitle(base, "Groceries").title).toBe("Groceries");
    expect("title" in setTodoTitle({ ...base, title: "x" }, "")).toBe(false);
  });

  it("exports plain text for search and old clients", () => {
    expect(todoToPlainText({ ...base, title: "List" })).toBe(
      "List\n[ ] one\n[x] two\n[ ] three",
    );
    expect(
      todoToPlainText({ items: [{ id: "a", text: " ", done: false }] }),
    ).toBe("");
  });

  it("repairs malformed data", () => {
    const fixed = normaliseTodo({
      items: [null, { text: 3, done: "yes" }, { id: "k", text: "ok" }],
    } as unknown as TodoData);
    expect(fixed.items).toHaveLength(2);
    expect(fixed.items[0]).toMatchObject({ text: "", done: true });
    expect(fixed.items[0].id).toBeTruthy();
    expect(fixed.items[1]).toEqual({ id: "k", text: "ok", done: false });
    expect(normaliseTodo(undefined)).toEqual({ items: [] });
  });
});
