import { describe, expect, it } from "vitest";

import {
  markdownToNoteDoc,
  noteDocToMarkdown,
  noteToPlainText,
  resolveNoteDoc,
} from "./noteSerialization";

const RICH = [
  "# Title",
  "",
  "Some **bold**, *italic* and ~~struck~~ text with a [link](https://example.com).",
  "",
  "- one",
  "- two",
  "",
  "1. first",
  "2. second",
  "",
  "- [ ] open",
  "- [x] done",
  "",
  "> a quote",
].join("\n");

describe("note serialisation", () => {
  it("round-trips markdown through the Lexical doc", () => {
    const doc = markdownToNoteDoc(RICH);
    expect(noteDocToMarkdown(doc)).toBe(RICH);
  });

  it("keeps the structure in the doc", () => {
    const doc = markdownToNoteDoc(RICH);
    const types = doc.root.children.map((c) => c.type);
    expect(types).toEqual([
      "heading",
      "paragraph",
      "paragraph",
      "paragraph",
      "list",
      "paragraph",
      "list",
      "paragraph",
      "list",
      "paragraph",
      "quote",
    ]);
    const checklist = doc.root.children[8] as unknown as {
      listType: string;
      children: { checked: boolean }[];
    };
    expect(checklist.listType).toBe("check");
    expect(checklist.children.map((c) => c.checked)).toEqual([false, true]);
  });

  it("keeps line breaks of plain text notes", () => {
    const text = "Line one\nLine two\n\n\nAfter blank lines";
    expect(noteDocToMarkdown(markdownToNoteDoc(text))).toBe(text);
  });

  it("opens old notes (no doc) from their content", () => {
    const doc = resolveNoteDoc({}, "Shopping\n- milk");
    expect(doc).not.toBeNull();
    expect(noteDocToMarkdown(doc!)).toBe("Shopping\n- milk");
    expect(resolveNoteDoc(undefined, "")).toBeNull();
  });

  it("uses the doc when it matches content", () => {
    const doc = markdownToNoteDoc("**hi**");
    expect(resolveNoteDoc({ doc }, "**hi**")).toBe(doc);
  });

  it("prefers content when an old client changed it", () => {
    const doc = markdownToNoteDoc("old text");
    const resolved = resolveNoteDoc({ doc }, "edited elsewhere");
    expect(noteDocToMarkdown(resolved!)).toBe("edited elsewhere");
  });

  it("falls back to content when the doc is unreadable", () => {
    const broken = {
      root: { type: "nope", children: [] },
    } as unknown as Parameters<typeof noteDocToMarkdown>[0];
    const resolved = resolveNoteDoc({ doc: broken }, "text");
    expect(noteDocToMarkdown(resolved!)).toBe("text");
  });

  it("caps the export at the content limit", () => {
    const long = "a".repeat(25000);
    expect(noteDocToMarkdown(markdownToNoteDoc(long))).toHaveLength(20000);
  });

  it("gives plain text without markup", () => {
    expect(noteToPlainText({}, "# Title\n\n**bold** [x](https://x.y)")).toBe(
      "Title\nbold x",
    );
    expect(noteToPlainText({}, "")).toBe("");
  });
});
