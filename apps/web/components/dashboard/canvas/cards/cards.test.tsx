// @vitest-environment jsdom

import type { LexicalEditor } from "lexical";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { $createParagraphNode, $createTextNode, $getRoot } from "lexical";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CardBodyProps, NoteData, TableData, TodoData } from "./types";
import NoteCard from "./note/NoteCard";
import { markdownToNoteDoc } from "./note/noteSerialization";
import TableCard from "./table/TableCard";
import TodoCard from "./todo/TodoCard";

vi.mock("@/lib/i18n/client", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

function props<D>(
  data: D,
  overrides: Partial<CardBodyProps<D>> = {},
): CardBodyProps<D> {
  return {
    item: { id: "i1", kind: "x", content: "", width: 240, height: 120 },
    data,
    style: {},
    editing: false,
    onChange: vi.fn(),
    onExitEdit: vi.fn(),
    ...overrides,
  };
}

// Lexical gives the editor a textbox role only while it's editable.
function noteRoot() {
  const root = document.querySelector('[aria-label="common.note"]');
  if (!root) throw new Error("no note editor");
  return root as HTMLElement;
}

function lexicalEditor(): LexicalEditor {
  const root = noteRoot();
  return (root as unknown as { __lexicalEditor: LexicalEditor })
    .__lexicalEditor;
}

function noteText() {
  return noteRoot().textContent;
}

describe("NoteCard", () => {
  it("shows old notes (no doc) from their content", () => {
    render(
      <NoteCard
        {...props<NoteData>(
          {},
          {
            item: {
              id: "n",
              kind: "note",
              content: "Old **text**",
              width: 240,
              height: 120,
            },
          },
        )}
      />,
    );
    expect(noteText()).toBe("Old text");
  });

  it("reports edits as doc + markdown and keeps them across re-renders", async () => {
    const onChange = vi.fn();
    const p = props<NoteData>({}, { editing: true, onChange });
    const { rerender } = render(<NoteCard {...p} />);
    const editor = lexicalEditor();
    await act(async () => {
      editor.update(() => {
        $getRoot()
          .clear()
          .append($createParagraphNode().append($createTextNode("typed")));
      });
    });
    // Reported once per frame, not per update.
    expect(onChange).not.toHaveBeenCalled();
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    expect(onChange).toHaveBeenCalledTimes(1);
    const patch = onChange.mock.calls.at(-1)![0];
    expect(patch.content).toBe("typed");
    expect(patch.data.doc.root.children[0].type).toBe("paragraph");

    // The parent hasn't applied the change yet and re-renders with the old
    // data: the text stays.
    rerender(<NoteCard {...p} />);
    expect(noteText()).toBe("typed");
    // Nor when it leaves edit mode and hands back what was emitted.
    rerender(
      <NoteCard
        {...p}
        editing={false}
        data={patch.data}
        item={{ ...p.item, content: patch.content }}
      />,
    );
    expect(noteText()).toBe("typed");
  });

  it("keeps edits when edit mode ends before the parent caught up", async () => {
    const onChange = vi.fn();
    const p = props<NoteData>({}, { editing: true, onChange });
    const { rerender } = render(<NoteCard {...p} />);
    await act(async () => {
      lexicalEditor().update(() => {
        $getRoot()
          .clear()
          .append($createParagraphNode().append($createTextNode("quick")));
      });
    });
    // Leaving edit mode reports pending edits; the props are still the old
    // (empty) ones on this render.
    rerender(<NoteCard {...p} editing={false} />);
    expect(onChange.mock.calls.at(-1)![0].content).toBe("quick");
    expect(noteText()).toBe("quick");
  });

  it("shows changes from outside while not editing", () => {
    const p = props<NoteData>(
      { doc: markdownToNoteDoc("first") },
      {
        item: {
          id: "n",
          kind: "note",
          content: "first",
          width: 240,
          height: 120,
        },
      },
    );
    const onChange = p.onChange as ReturnType<typeof vi.fn>;
    const { rerender } = render(<NoteCard {...p} />);
    expect(noteText()).toBe("first");
    rerender(
      <NoteCard
        {...p}
        data={{ doc: markdownToNoteDoc("second") }}
        item={{ ...p.item, content: "second" }}
      />,
    );
    expect(noteText()).toBe("second");
    // Showing it isn't an edit.
    expect(onChange).not.toHaveBeenCalled();
  });

  it("leaves edit mode on Escape", () => {
    const onExitEdit = vi.fn();
    render(
      <NoteCard {...props<NoteData>({}, { editing: true, onExitEdit })} />,
    );
    fireEvent.keyDown(screen.getByRole("textbox", { name: "common.note" }), {
      key: "Escape",
    });
    expect(onExitEdit).toHaveBeenCalled();
  });
});

describe("TodoCard", () => {
  it("adds items with Enter and keeps typing local", () => {
    const onChange = vi.fn();
    render(
      <TodoCard
        {...props<TodoData>({ items: [] }, { editing: true, onChange })}
      />,
    );
    const add = screen.getByRole("textbox", {
      name: "canvases.cards.add_item",
    });
    fireEvent.change(add, { target: { value: "milk" } });
    fireEvent.keyDown(add, { key: "Enter" });
    const last = onChange.mock.calls.at(-1)![0];
    expect(last.data.items.map((i: { text: string }) => i.text)).toEqual([
      "milk",
    ]);
    expect(last.content).toBe("[ ] milk");

    // Enter in an item splits it and adds the next one after it.
    const item = screen.getByRole("textbox", {
      name: "canvases.cards.todo_item",
    });
    (item as HTMLTextAreaElement).setSelectionRange(2, 2);
    fireEvent.keyDown(item, { key: "Enter" });
    const split = onChange.mock.calls.at(-1)![0];
    expect(split.data.items.map((i: { text: string }) => i.text)).toEqual([
      "mi",
      "lk",
    ]);
    expect(document.activeElement).toBe(
      screen.getAllByRole("textbox", { name: "canvases.cards.todo_item" })[1],
    );

    // Backspace at the start joins it back.
    fireEvent.keyDown(document.activeElement!, { key: "Backspace" });
    expect(
      onChange.mock.calls
        .at(-1)![0]
        .data.items.map((i: { text: string }) => i.text),
    ).toEqual(["milk"]);
  });

  it("toggles a checkbox without edit mode", () => {
    const onChange = vi.fn();
    render(
      <TodoCard
        {...props<TodoData>(
          { items: [{ id: "a", text: "milk", done: false }] },
          { onChange },
        )}
      />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "milk" }));
    expect(onChange.mock.calls[0][0].data.items[0].done).toBe(true);
    expect(screen.getByRole("checkbox", { name: "milk" })).toHaveProperty(
      "ariaChecked",
      "true",
    );
  });

  it("reorders with Alt+Arrow", () => {
    const onChange = vi.fn();
    render(
      <TodoCard
        {...props<TodoData>(
          {
            items: [
              { id: "a", text: "one", done: false },
              { id: "b", text: "two", done: false },
            ],
          },
          { editing: true, onChange },
        )}
      />,
    );
    const [first] = screen.getAllByRole("textbox", {
      name: "canvases.cards.todo_item",
    });
    fireEvent.keyDown(first, { key: "ArrowDown", altKey: true });
    expect(
      onChange.mock.calls
        .at(-1)![0]
        .data.items.map((i: { id: string }) => i.id),
    ).toEqual(["b", "a"]);
  });
});

describe("TableCard", () => {
  const data: TableData = {
    rows: [
      ["a", "b"],
      ["c", "d"],
    ],
  };
  const cell = (r: number, c: number) =>
    screen.getAllByRole("textbox")[r * 2 + c];

  it("moves with Tab and adds a row after the last cell", () => {
    const onChange = vi.fn();
    render(<TableCard {...props(data, { editing: true, onChange })} />);
    fireEvent.keyDown(cell(0, 0), { key: "Tab" });
    expect(document.activeElement).toBe(cell(0, 1));
    fireEvent.keyDown(cell(0, 1), { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(cell(0, 0));
    fireEvent.keyDown(cell(1, 1), { key: "Tab" });
    expect(onChange.mock.calls.at(-1)![0].data.rows).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["", ""],
    ]);
    expect(document.activeElement).toBe(screen.getAllByRole("textbox")[4]);
  });

  it("edits cells and exports markdown", () => {
    const onChange = vi.fn();
    render(<TableCard {...props(data, { editing: true, onChange })} />);
    fireEvent.change(cell(1, 0), { target: { value: "x" } });
    expect(onChange.mock.calls.at(-1)![0]).toEqual({
      data: {
        rows: [
          ["a", "b"],
          ["x", "d"],
        ],
      },
      content: "| a | b |\n| --- | --- |\n| x | d |",
    });
  });
});
