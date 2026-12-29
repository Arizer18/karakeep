// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { CanvasItem } from "./CanvasItemView";
import CanvasItemView from "./CanvasItemView";

vi.mock("@/lib/i18n/client", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

const note: CanvasItem = {
  key: "k1",
  bookmarkId: null,
  kind: "note",
  x: 0,
  y: 0,
  width: 240,
  height: 180,
  content: "",
};

function renderNote(autoFocus?: boolean) {
  return render(
    <CanvasItemView
      item={note}
      selected
      autoFocus={autoFocus}
      preview={undefined}
      previewMissing={false}
      onPointerAction={vi.fn()}
      onContentChange={vi.fn()}
      onRemove={vi.fn()}
    />,
  );
}

it("focuses a newly added note so typing goes into it (regression)", () => {
  renderNote(true);
  expect(document.activeElement).toBe(
    screen.getByRole("textbox", { name: "common.note" }),
  );
});

it("doesn't steal focus for existing notes", () => {
  renderNote();
  expect(document.activeElement).toBe(document.body);
});
