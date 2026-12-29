import type { Klass, LexicalNode, SerializedEditorState } from "lexical";
import { CodeHighlightNode, CodeNode } from "@lexical/code";
import { LinkNode } from "@lexical/link";
import { ListItemNode, ListNode } from "@lexical/list";
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  CHECK_LIST,
  TRANSFORMERS,
} from "@lexical/markdown";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { $getRoot, createEditor } from "lexical";

import type { NoteData } from "../types";
import { capContent } from "../types";

export const NOTE_NODES: Klass<LexicalNode>[] = [
  HeadingNode,
  QuoteNode,
  ListNode,
  ListItemNode,
  LinkNode,
  CodeNode,
  CodeHighlightNode,
];

// Checklists before plain lists, so "- [ ] " imports as a checklist item.
export const NOTE_TRANSFORMERS = [CHECK_LIST, ...TRANSFORMERS];

// Keep blank lines and single line breaks as typed: old notes were plain text
// and old clients show `content` in a plain text field.
const PRESERVE_NEW_LINES = true;

/** Inside an editor read: the note as markdown, for `content`. */
export function $noteToMarkdown() {
  return capContent(
    $convertToMarkdownString(NOTE_TRANSFORMERS, undefined, PRESERVE_NEW_LINES),
  );
}

/** Inside an editor update: replace the note with this markdown. */
export function $noteFromMarkdown(markdown: string) {
  $convertFromMarkdownString(
    markdown,
    NOTE_TRANSFORMERS,
    undefined,
    PRESERVE_NEW_LINES,
  );
}

function headlessEditor() {
  return createEditor({
    namespace: "canvas-note",
    nodes: NOTE_NODES,
    onError: (error) => {
      throw error;
    },
  });
}

function editorWithDoc(doc: SerializedEditorState) {
  const editor = headlessEditor();
  editor.setEditorState(editor.parseEditorState(doc));
  return editor;
}

export function noteDocToMarkdown(doc: SerializedEditorState) {
  return editorWithDoc(doc).getEditorState().read($noteToMarkdown);
}

export function markdownToNoteDoc(markdown: string): SerializedEditorState {
  const editor = headlessEditor();
  editor.update(() => $noteFromMarkdown(markdown), { discrete: true });
  return editor.getEditorState().toJSON();
}

/**
 * The document a note opens with. `data.doc` when it matches `content`;
 * otherwise `content` wins: notes from before rich text have no doc, and an
 * old client may have edited `content` and left the doc behind. Null for an
 * empty note.
 */
export function resolveNoteDoc(
  data: NoteData | undefined,
  content: string,
): SerializedEditorState | null {
  const doc = data?.doc;
  if (doc) {
    try {
      if (noteDocToMarkdown(doc) === capContent(content)) return doc;
    } catch {
      // A doc this version can't read: fall back to the text.
    }
  }
  if (!content) return null;
  return markdownToNoteDoc(content);
}

/** The note's text without formatting, e.g. for search or a title. */
export function noteToPlainText(data: NoteData | undefined, content = "") {
  const doc = resolveNoteDoc(data, content);
  if (!doc) return "";
  return editorWithDoc(doc)
    .getEditorState()
    .read(() => $getRoot().getTextContent())
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}
