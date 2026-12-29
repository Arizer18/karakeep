"use client";

import type { LexicalEditor, SerializedEditorState } from "lexical";
import { useRef } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

import type { NoteEmit } from "./NoteEditor";
import NoteEditor from "./NoteEditor";

// The wide reading and writing view for long notes. It has its own editor,
// started from the card's current document; edits are reported as they
// happen, like the card's.
export default function NoteDocumentDialog({
  open,
  initialDoc,
  longForm,
  onEmit,
  onLongFormChange,
  onClose,
  readOnly,
}: {
  open: boolean;
  initialDoc: SerializedEditorState | null;
  longForm: boolean;
  onEmit: (emit: NoteEmit) => void;
  onLongFormChange: (longForm: boolean) => void;
  onClose: () => void;
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const editorRef = useRef<LexicalEditor | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        data-card-interactive
        className="flex h-[min(90dvh,56rem)] w-[min(100vw-1rem,52rem)] max-w-none flex-col gap-0 p-0 max-sm:h-dvh max-sm:w-screen max-sm:rounded-none"
        // Keep keys and pointers away from the board underneath.
        onKeyDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        // Start writing at the end of the document.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          requestAnimationFrame(() =>
            editorRef.current?.focus(undefined, {
              defaultSelection: "rootEnd",
            }),
          );
        }}
      >
        <div className="flex shrink-0 items-center gap-3 border-b px-4 py-2 pr-12">
          <DialogTitle className="text-sm font-medium text-muted-foreground">
            {t("canvases.cards.document")}
          </DialogTitle>
          {!readOnly && (
            <div className="ml-auto flex items-center gap-2">
              <Switch
                id="note-long-form"
                checked={longForm}
                onCheckedChange={onLongFormChange}
              />
              <Label htmlFor="note-long-form" className="text-xs font-normal">
                {t("canvases.cards.show_as_document")}
              </Label>
            </div>
          )}
        </div>
        {open && (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <NoteEditor
              initialDoc={initialDoc}
              editable={!readOnly}
              editorRef={editorRef}
              onEmit={onEmit}
              ariaLabel={t("canvases.cards.document")}
              placeholder={t("canvases.cards.document_placeholder")}
              contentClassName={cn(
                "min-h-[60vh] px-6 py-6 text-base leading-relaxed outline-none sm:px-12",
                "[&>*:first-child]:mt-0 [&_h1]:mb-2 [&_h1]:mt-6 [&_h1]:text-3xl [&_h2]:mb-1 [&_h2]:mt-5 [&_h2]:text-2xl [&_h3]:mt-4 [&_h3]:text-xl",
              )}
              placeholderClassName="pointer-events-none absolute left-6 top-6 select-none text-base text-muted-foreground sm:left-12"
              formatBar={{}}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
