"use client";

import type {
  EditorState,
  LexicalEditor,
  SerializedEditorState,
} from "lexical";
import { useCallback, useEffect, useRef, useState } from "react";
import { $isListItemNode } from "@lexical/list";
import { CheckListPlugin } from "@lexical/react/LexicalCheckListPlugin";
import { ClickableLinkPlugin } from "@lexical/react/LexicalClickableLinkPlugin";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { TabIndentationPlugin } from "@lexical/react/LexicalTabIndentationPlugin";
import { mergeRegister } from "@lexical/utils";
import {
  $getNearestNodeFromDOMNode,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  FORMAT_TEXT_COMMAND,
  KEY_DOWN_COMMAND,
  KEY_ESCAPE_COMMAND,
} from "lexical";

import type { NoteFormatBarProps } from "./NoteFormatBar";
import type { BlockType } from "./noteCommands";
import NoteFormatBar from "./NoteFormatBar";
import {
  $readFormatState,
  normaliseLinkUrl,
  setBlockType,
} from "./noteCommands";
import {
  $noteToMarkdown,
  NOTE_NODES,
  NOTE_TRANSFORMERS,
} from "./noteSerialization";
import { NOTE_THEME } from "./noteTheme";

/** Updates made to show data from outside; they aren't edits to report. */
export const NOTE_SYNC_TAG = "canvas-note-sync";

export interface NoteEmit {
  doc: SerializedEditorState;
  markdown: string;
}

function ShortcutsPlugin({
  onEscape,
  openLink,
}: {
  onEscape?: () => void;
  openLink: () => void;
}) {
  const [editor] = useLexicalComposerContext();
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  const openLinkRef = useRef(openLink);
  openLinkRef.current = openLink;

  useEffect(() => {
    const block = (type: BlockType) => {
      const current = editor.getEditorState().read($readFormatState).block;
      setBlockType(editor, type, current);
    };
    return mergeRegister(
      editor.registerCommand(
        KEY_ESCAPE_COMMAND,
        (event) => {
          if (!escapeRef.current) return false;
          event.preventDefault();
          escapeRef.current();
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        KEY_DOWN_COMMAND,
        (event) => {
          if (!(event.metaKey || event.ctrlKey) || event.altKey) return false;
          const key = event.key.toLowerCase();
          let handled = true;
          if (!event.shiftKey && key === "k") openLinkRef.current();
          else if (event.shiftKey && key === "x")
            editor.dispatchCommand(FORMAT_TEXT_COMMAND, "strikethrough");
          else if (event.shiftKey && event.code === "Digit1") block("h1");
          else if (event.shiftKey && event.code === "Digit2") block("h2");
          else if (event.shiftKey && key === "u") block("bullet");
          else if (event.shiftKey && key === "o") block("number");
          else handled = false;
          if (handled) event.preventDefault();
          return handled;
        },
        COMMAND_PRIORITY_HIGH,
      ),
    );
  }, [editor]);
  return null;
}

function BridgePlugin({
  editable,
  editorRef,
  onEmit,
}: {
  editable: boolean;
  editorRef?: React.MutableRefObject<LexicalEditor | null>;
  onEmit: (emit: NoteEmit) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const emitRef = useRef(onEmit);
  emitRef.current = onEmit;

  useEffect(() => {
    if (editorRef) editorRef.current = editor;
  }, [editor, editorRef]);

  // Edits are reported at most once a frame: fast typing commits an update
  // per key, and serialising (plus the parent's re-render) per key adds up.
  // Pending edits are always reported before leaving edit mode or unmounting.
  const pendingRef = useRef<EditorState | null>(null);
  const frameRef = useRef(0);
  const flush = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
    const state = pendingRef.current;
    if (!state) return;
    pendingRef.current = null;
    emitRef.current({
      doc: state.toJSON(),
      markdown: state.read($noteToMarkdown),
    });
  }, []);

  useEffect(() => {
    editor.setEditable(editable);
    return flush;
  }, [editor, editable, flush]);

  useEffect(() => {
    const unregister = editor.registerUpdateListener(
      ({ editorState, dirtyElements, dirtyLeaves, tags }) => {
        if (tags.has(NOTE_SYNC_TAG)) return;
        if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
        pendingRef.current = editorState;
        if (!frameRef.current) frameRef.current = requestAnimationFrame(flush);
      },
    );
    return () => {
      unregister();
      flush();
    };
  }, [editor, flush]);

  // Ticking a checklist item works without entering edit mode. (Lexical's
  // own checklist handling only runs while editable.)
  useEffect(() => {
    // Lexical ignores what a root listener returns, so the DOM listeners are
    // removed here (also when the root changes).
    let detach: (() => void) | null = null;
    const unregister = editor.registerRootListener((root) => {
      detach?.();
      detach = null;
      if (!root) return;
      const hit = (event: MouseEvent | PointerEvent) => {
        if (editor.isEditable()) return null;
        const li = (event.target as HTMLElement).closest?.("li");
        if (!li || !root.contains(li)) return null;
        const listEl = li.parentElement as
          | (HTMLElement & { __lexicalListType?: string })
          | null;
        if (listEl?.__lexicalListType !== "check") return null;
        const rect = li.getBoundingClientRect();
        const zoom = rect.width / (li.offsetWidth || rect.width) || 1;
        return event.clientX - rect.left < 20 * zoom ? li : null;
      };
      const onPointerDown = (event: PointerEvent) => {
        if (hit(event)) event.stopPropagation();
      };
      const onClick = (event: MouseEvent) => {
        const li = hit(event);
        if (!li) return;
        event.preventDefault();
        editor.update(() => {
          const node = $getNearestNodeFromDOMNode(li);
          if ($isListItemNode(node)) node.toggleChecked();
        });
      };
      root.addEventListener("pointerdown", onPointerDown);
      root.addEventListener("click", onClick);
      detach = () => {
        root.removeEventListener("pointerdown", onPointerDown);
        root.removeEventListener("click", onClick);
      };
    });
    return () => {
      unregister();
      detach?.();
    };
  }, [editor]);
  return null;
}

export interface NoteEditorProps {
  /** Read once, when the editor mounts. */
  initialDoc: SerializedEditorState | null;
  editable: boolean;
  onEmit: (emit: NoteEmit) => void;
  onEscape?: () => void;
  editorRef?: React.MutableRefObject<LexicalEditor | null>;
  placeholder: string;
  contentClassName?: string;
  placeholderClassName?: string;
  ariaLabel: string;
  /** Show the format bar (only while editable). */
  formatBar?: Omit<NoteFormatBarProps, "linkOpen" | "setLinkOpen">;
}

export default function NoteEditor({
  initialDoc,
  editable,
  onEmit,
  onEscape,
  editorRef,
  placeholder,
  contentClassName,
  placeholderClassName,
  ariaLabel,
  formatBar,
}: NoteEditorProps) {
  const [linkOpen, setLinkOpen] = useState(false);
  // The editor is uncontrolled: its initial state is read once. Later changes
  // from outside go through `editorRef` (see NoteCard).
  const [initialConfig] = useState(() => ({
    namespace: "canvas-note",
    nodes: NOTE_NODES,
    theme: NOTE_THEME,
    editable,
    editorState: initialDoc ? JSON.stringify(initialDoc) : undefined,
    onError: (error: Error) => console.error(error),
  }));

  useEffect(() => {
    if (!editable) setLinkOpen(false);
  }, [editable]);

  return (
    <LexicalComposer initialConfig={initialConfig}>
      {editable && formatBar && (
        <NoteFormatBar
          {...formatBar}
          linkOpen={linkOpen}
          setLinkOpen={setLinkOpen}
        />
      )}
      <div className="relative">
        <RichTextPlugin
          contentEditable={
            <ContentEditable
              aria-label={ariaLabel}
              className={contentClassName}
            />
          }
          placeholder={
            <div
              aria-hidden
              className={
                placeholderClassName ??
                "pointer-events-none absolute left-0 top-0 select-none opacity-50"
              }
            >
              {placeholder}
            </div>
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
      </div>
      <HistoryPlugin />
      <ListPlugin />
      <CheckListPlugin />
      <LinkPlugin validateUrl={(url) => normaliseLinkUrl(url) === url} />
      <ClickableLinkPlugin newTab />
      <TabIndentationPlugin />
      <MarkdownShortcutPlugin transformers={NOTE_TRANSFORMERS} />
      <ShortcutsPlugin
        onEscape={onEscape}
        openLink={() => {
          if (editable && formatBar) setLinkOpen(true);
        }}
      />
      <BridgePlugin editable={editable} editorRef={editorRef} onEmit={onEmit} />
    </LexicalComposer>
  );
}
