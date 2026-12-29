"use client";

import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister } from "@lexical/utils";
import {
  COMMAND_PRIORITY_LOW,
  FORMAT_TEXT_COMMAND,
  SELECTION_CHANGE_COMMAND,
} from "lexical";
import {
  Bold,
  Check,
  Heading1,
  Heading2,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Maximize2,
  Strikethrough,
  TextQuote,
  Underline,
  X,
} from "lucide-react";

import type { CardColor } from "../cardColors";
import CardColorPicker from "../CardColorPicker";
import { useFloatingPosition } from "../useFloatingPosition";
import { cardSwatchClass } from "../cardColors";
import type { BlockType, FormatState } from "./noteCommands";
import {
  $readFormatState,
  EMPTY_FORMAT,
  normaliseLinkUrl,
  setBlockType,
  setLink,
} from "./noteCommands";

const BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-foreground/80 hover:bg-accent hover:text-foreground [@media(pointer:coarse)]:size-9";
const ACTIVE = "bg-accent text-foreground";

function useFormatState() {
  const [editor] = useLexicalComposerContext();
  const [state, setState] = useState<FormatState>(EMPTY_FORMAT);
  useEffect(() => {
    const read = () => setState(editor.getEditorState().read($readFormatState));
    read();
    return mergeRegister(
      editor.registerUpdateListener(({ editorState }) =>
        setState(editorState.read($readFormatState)),
      ),
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          read();
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
    );
  }, [editor]);
  return state;
}

export interface NoteFormatBarProps {
  /** Float above this element; without it the bar renders in place. */
  anchorRef?: React.RefObject<HTMLElement | null>;
  linkOpen: boolean;
  setLinkOpen: (open: boolean) => void;
  color?: CardColor;
  onColorChange?: (color: CardColor) => void;
  onOpenDocument?: () => void;
}

export default function NoteFormatBar({
  anchorRef,
  linkOpen,
  setLinkOpen,
  color,
  onColorChange,
  onOpenDocument,
}: NoteFormatBarProps) {
  const { t } = useTranslation();
  const [editor] = useLexicalComposerContext();
  const format = useFormatState();
  const barRef = useRef<HTMLDivElement>(null);
  const pos = useFloatingPosition(anchorRef, barRef);
  const [linkDraft, setLinkDraft] = useState("");

  useEffect(() => {
    if (linkOpen) setLinkDraft(format.link ?? "");
    // Only when the link field opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkOpen]);

  const closeLink = () => {
    setLinkOpen(false);
    editor.focus();
  };
  const applyLink = () => {
    const url = normaliseLinkUrl(linkDraft);
    if (url || !linkDraft.trim()) setLink(editor, url);
    closeLink();
  };

  const blockButton = (type: BlockType, Icon: LucideIcon, label: string) => (
    <button
      key={type}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={format.block === type}
      className={cn(BUTTON, format.block === type && ACTIVE)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => setBlockType(editor, type, format.block)}
    >
      <Icon className="size-4" />
    </button>
  );
  const textButton = (
    type: "bold" | "italic" | "underline" | "strikethrough",
    Icon: LucideIcon,
    label: string,
  ) => (
    <button
      key={type}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={format[type]}
      className={cn(BUTTON, format[type] && ACTIVE)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, type)}
    >
      <Icon className="size-4" />
    </button>
  );
  const divider = <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />;

  const bar = (
    <div
      ref={barRef}
      data-card-interactive
      role="toolbar"
      tabIndex={-1}
      aria-label={t("canvases.cards.format.toolbar")}
      // The canvas mustn't treat clicks here as clicks on the board.
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={cn(
        "flex max-w-[calc(100vw-1rem)] items-center gap-0.5 overflow-x-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg",
        anchorRef ? "fixed z-50" : "sticky top-2 z-10 mx-auto my-2 w-fit",
        anchorRef && !pos && "invisible",
      )}
      style={anchorRef && pos ? { top: pos.top, left: pos.left } : undefined}
    >
      {linkOpen ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
        >
          <Link2 className="ml-1 size-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={linkDraft}
            onChange={(e) => setLinkDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                closeLink();
              }
            }}
            placeholder={t("canvases.cards.format.link_placeholder")}
            aria-label={t("canvases.cards.format.link")}
            className="h-7 w-56 bg-transparent px-1 text-sm outline-none"
          />
          <button
            type="submit"
            className={BUTTON}
            title={t("canvases.cards.format.apply_link")}
            aria-label={t("canvases.cards.format.apply_link")}
          >
            <Check className="size-4" />
          </button>
          {format.link && (
            <button
              type="button"
              className={BUTTON}
              title={t("canvases.cards.format.remove_link")}
              aria-label={t("canvases.cards.format.remove_link")}
              onClick={() => {
                setLink(editor, null);
                closeLink();
              }}
            >
              <X className="size-4" />
            </button>
          )}
        </form>
      ) : (
        <>
          {blockButton("h1", Heading1, t("canvases.cards.format.heading_1"))}
          {blockButton("h2", Heading2, t("canvases.cards.format.heading_2"))}
          {divider}
          {textButton("bold", Bold, t("canvases.cards.format.bold"))}
          {textButton("italic", Italic, t("canvases.cards.format.italic"))}
          {textButton(
            "underline",
            Underline,
            t("canvases.cards.format.underline"),
          )}
          {textButton(
            "strikethrough",
            Strikethrough,
            t("canvases.cards.format.strikethrough"),
          )}
          {divider}
          {blockButton("bullet", List, t("canvases.cards.format.bullet_list"))}
          {blockButton(
            "number",
            ListOrdered,
            t("canvases.cards.format.numbered_list"),
          )}
          {blockButton(
            "check",
            ListChecks,
            t("canvases.cards.format.checklist"),
          )}
          {blockButton("quote", TextQuote, t("canvases.cards.format.quote"))}
          <button
            type="button"
            title={t("canvases.cards.format.link")}
            aria-label={t("canvases.cards.format.link")}
            className={cn(BUTTON, format.link && ACTIVE)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setLinkOpen(true)}
          >
            <Link2 className="size-4" />
          </button>
          {onColorChange && color && (
            <>
              {divider}
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    title={t("canvases.cards.color")}
                    aria-label={t("canvases.cards.color")}
                    className={BUTTON}
                    onMouseDown={(e) => e.preventDefault()}
                  >
                    <span
                      className={cn(
                        "size-4 rounded-full ring-1 ring-black/20 dark:ring-white/30",
                        cardSwatchClass(color),
                      )}
                    />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  data-card-interactive
                  className="w-auto p-2"
                  onOpenAutoFocus={(e) => e.preventDefault()}
                  onCloseAutoFocus={(e) => e.preventDefault()}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <CardColorPicker value={color} onChange={onColorChange} />
                </PopoverContent>
              </Popover>
            </>
          )}
          {onOpenDocument && (
            <button
              type="button"
              title={t("canvases.cards.open_document")}
              aria-label={t("canvases.cards.open_document")}
              className={BUTTON}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onOpenDocument}
            >
              <Maximize2 className="size-4" />
            </button>
          )}
        </>
      )}
    </div>
  );

  return anchorRef ? createPortal(bar, document.body) : bar;
}
