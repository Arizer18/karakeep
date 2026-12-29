// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { CanvasItem } from "./CanvasItemView";
import CanvasItemView from "./CanvasItemView";

vi.mock("@/lib/i18n/client", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

const column: CanvasItem = {
  key: "c1",
  bookmarkId: null,
  kind: "column",
  x: 0,
  y: 0,
  width: 300,
  height: 120,
  content: "Ideas",
};
const todo: CanvasItem = {
  ...column,
  key: "t1",
  kind: "todo",
  content: "",
  data: { items: [] },
};

function renderItem(item: CanvasItem, editing = false, selected = true) {
  return render(
    <CanvasItemView
      item={item}
      selected={selected}
      editing={editing}
      childCount={2}
      onChange={vi.fn()}
      onExitEdit={vi.fn()}
    />,
  );
}

it("renders the body for the card's kind", () => {
  renderItem(column);
  expect(screen.getByText("Ideas")).not.toBeNull();
  expect(screen.getByText("2")).not.toBeNull();
});

it("paints the background only for kinds whose body doesn't", () => {
  const { container } = renderItem(column);
  const frame = (el: Element) => el.querySelector("[data-canvas-item] > div")!;
  expect(frame(container).className).toMatch(/bg-/);
  cleanup();
  const other = renderItem(todo);
  expect(frame(other.container).className).not.toMatch(/\bbg-/);
});

it("shows resize handles and the line handle only when selected", () => {
  const { container, rerender } = renderItem(todo);
  expect(container.querySelectorAll("[data-handle]")).toHaveLength(8);
  rerender(
    <CanvasItemView
      item={{ ...todo, style: { locked: true } }}
      selected
      editing={false}
      showLineHandle
      onChange={vi.fn()}
      onExitEdit={vi.fn()}
    />,
  );
  expect(container.querySelectorAll("[data-handle]")).toHaveLength(0);
  expect(container.querySelector("[data-connector-handle]")).not.toBeNull();
  cleanup();
  const other = renderItem(todo, false, false);
  expect(other.container.querySelectorAll("[data-handle]")).toHaveLength(0);
});
