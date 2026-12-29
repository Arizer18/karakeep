"use client";

import type { LexicalEditor, SerializedEditorState } from "lexical";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { CLEAR_HISTORY_COMMAND, $createParagraphNode, $getRoot } from "lexical";
import { FileText } from "lucide-react";

import type { CardColor } from "../cardColors";
import type { CardBodyProps, NoteData } from "../types";
import { cardBackgroundClass, resolveCardColor } from "../cardColors";
import { useReportHeight } from "../useCardDraft";
import type { NoteEmit } from "./NoteEditor";
import NoteDocumentDialog from "./NoteDocumentDialog";
import NoteEditor, { NOTE_SYNC_TAG } from "./NoteEditor";
import { resolveNoteDoc } from "./noteSerialization";

/** Notes without a colour keep the yellow they always had. */
export const NOTE_DEFAULT_COLOR: CardColor = "yellow";

function caretRangeAt(x: number, y: number): Range | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (
      x: number,
      y: number,
    ) => { offsetNode: Node; offset: number } | null;
  };
  if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(x, y);
    if (!pos) return null;
    const range = document.createRange();
    range.setStart(pos.offsetNode, pos.offset);
    return range;
  }
  return document.caretRangeFromPoint?.(x, y) ?? null;
}

export default function NoteCard({
  item,
  data,
  style,
  editing,
  readOnly,
  onChange,
  onRequestHeight,
  onExitEdit,
}: CardBodyProps<NoteData>) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<LexicalEditor | null>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const [documentOpen, setDocumentOpen] = useState(false);
  const longForm = !!data.longForm;
  const color = resolveCardColor(style.color, NOTE_DEFAULT_COLOR);

  const [initialDoc] = useState(() => resolveNoteDoc(data, item.content));
  // What the editor shows, as the parent last gave or got it. A parent
  // re-render with these same values never touches the editor.
  const knownRef = useRef({ doc: data.doc, content: item.content });
  const dataRef = useRef(data);
  dataRef.current = data;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const cardEditable = editing && !readOnly && !longForm && !documentOpen;

  const emit = useCallback(({ doc, markdown }: NoteEmit) => {
    knownRef.current = { doc, content: markdown };
    onChangeRef.current({
      data: { ...dataRef.current, doc },
      content: markdown,
    });
  }, []);

  // Data from outside (undo on the board, a reload after a conflict, another
  // tab): shown once the card editor isn't in use. Only a change of the props
  // counts, so props that haven't caught up with an edit yet don't undo it.
  const prevPropsRef = useRef(knownRef.current);
  const externalRef = useRef(false);
  useEffect(() => {
    const editor = editorRef.current;
    const prev = prevPropsRef.current;
    const changed = prev.doc !== data.doc || prev.content !== item.content;
    prevPropsRef.current = { doc: data.doc, content: item.content };
    const known = knownRef.current;
    const echo = known.doc === data.doc && known.content === item.content;
    if (echo) externalRef.current = false;
    else if (changed) externalRef.current = true;
    if (!editor || cardEditable || !externalRef.current) return;
    externalRef.current = false;
    knownRef.current = { doc: data.doc, content: item.content };
    const next = resolveNoteDoc(data, item.content);
    const current = editor.getEditorState().toJSON();
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    if (next) {
      editor.setEditorState(editor.parseEditorState(next), {
        tag: NOTE_SYNC_TAG,
      });
    } else {
      editor.update(
        () => {
          $getRoot().clear().append($createParagraphNode());
        },
        { tag: NOTE_SYNC_TAG },
      );
    }
    editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
  }, [data, item.content, cardEditable]);

  // Entering edit mode: caret where the card was (double-)clicked, else at
  // the end. Leaving it: drop the focus so board shortcuts work again.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (!cardEditable) {
      const root = editor.getRootElement();
      if (root && root.contains(document.activeElement)) {
        editor.blur();
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
      return;
    }
    const frame = requestAnimationFrame(() => {
      const root = editor.getRootElement();
      if (!root) return;
      const point = lastPointRef.current;
      lastPointRef.current = null;
      const range = point ? caretRangeAt(point.x, point.y) : null;
      if (range && root.contains(range.startContainer)) {
        root.focus({ preventScroll: true });
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      } else {
        editor.focus(undefined, { defaultSelection: "rootEnd" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [cardEditable]);

  // A document card opens the wide view to edit.
  useEffect(() => {
    if (editing && longForm) setDocumentOpen(true);
  }, [editing, longForm]);

  useReportHeight(measureRef, longForm ? undefined : onRequestHeight);

  const documentInitial = useMemo<SerializedEditorState | null>(
    () =>
      documentOpen
        ? (editorRef.current?.getEditorState().toJSON() ?? null)
        : null,
    [documentOpen],
  );

  const closeDocument = () => {
    setDocumentOpen(false);
    if (dataRef.current.longForm) onExitEdit();
  };

  const onDocumentEmit = useCallback(
    (change: NoteEmit) => {
      emit(change);
      // Mirror into the card's editor so the card shows the same text.
      const editor = editorRef.current;
      if (editor) {
        editor.setEditorState(editor.parseEditorState(change.doc), {
          tag: NOTE_SYNC_TAG,
        });
      }
    },
    [emit],
  );

  return (
    <div
      ref={rootRef}
      data-card-body="note"
      className={cn(
        "relative size-full overflow-hidden",
        cardBackgroundClass(color),
      )}
      onPointerDown={(e) => {
        lastPointRef.current = { x: e.clientX, y: e.clientY };
        // Selecting text mustn't drag the card.
        if (cardEditable) e.stopPropagation();
      }}
      onDoubleClick={(e) => {
        lastPointRef.current = { x: e.clientX, y: e.clientY };
        if (cardEditable) e.stopPropagation();
      }}
    >
      {longForm && (
        <div className="absolute left-3 top-2.5 flex items-center gap-1.5 text-xs font-medium opacity-60">
          <FileText className="size-3.5" />
          {t("canvases.cards.document")}
        </div>
      )}
      <div
        ref={measureRef}
        className={cn(
          "px-4 py-3",
          // A document card shows its beginning, fading out at the bottom.
          longForm &&
            "h-full pt-9 [mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]",
        )}
      >
        <NoteEditor
          initialDoc={initialDoc}
          editable={cardEditable}
          editorRef={editorRef}
          onEmit={emit}
          onEscape={onExitEdit}
          ariaLabel={t("common.note")}
          placeholder={t("canvases.cards.note_placeholder")}
          contentClassName={cn(
            "break-words text-sm leading-relaxed outline-none",
            cardEditable ? "cursor-text" : "cursor-[inherit] select-none",
          )}
          formatBar={{
            anchorRef: rootRef,
            color,
            onColorChange: (c) => onChange({ style: { color: c } }),
            onOpenDocument: () => setDocumentOpen(true),
          }}
        />
      </div>
      <NoteDocumentDialog
        open={documentOpen}
        initialDoc={documentInitial}
        longForm={longForm}
        readOnly={readOnly}
        onEmit={onDocumentEmit}
        onLongFormChange={(next) =>
          onChange({ data: { ...dataRef.current, longForm: next } })
        }
        onClose={closeDocument}
      />
    </div>
  );
}
