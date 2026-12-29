import type { ElementNode, LexicalEditor } from "lexical";
import {
  $createLinkNode,
  $isLinkNode,
  TOGGLE_LINK_COMMAND,
} from "@lexical/link";
import {
  $isListNode,
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListNode,
  REMOVE_LIST_COMMAND,
} from "@lexical/list";
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
  $isQuoteNode,
} from "@lexical/rich-text";
import { $getNearestNodeOfType } from "@lexical/utils";
import {
  $createParagraphNode,
  $createTextNode,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isRootOrShadowRoot,
} from "lexical";

export type BlockType =
  | "paragraph"
  | "h1"
  | "h2"
  | "h3"
  | "quote"
  | "bullet"
  | "number"
  | "check";

export interface FormatState {
  block: BlockType;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  link: string | null;
}

export const EMPTY_FORMAT: FormatState = {
  block: "paragraph",
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  link: null,
};

/** Inside an editor read: the formats at the selection. */
export function $readFormatState(): FormatState {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return EMPTY_FORMAT;
  const anchor = selection.anchor.getNode();
  let block: BlockType = "paragraph";
  const list = $getNearestNodeOfType(anchor, ListNode);
  if (list) {
    const type = list.getListType();
    block =
      type === "check" ? "check" : type === "number" ? "number" : "bullet";
  } else {
    const top = anchor.getTopLevelElement();
    if ($isHeadingNode(top)) {
      const tag = top.getTag();
      block = tag === "h1" || tag === "h2" ? tag : "h3";
    } else if ($isQuoteNode(top)) {
      block = "quote";
    }
  }
  const parent = anchor.getParent();
  const linkNode = $isLinkNode(anchor)
    ? anchor
    : $isLinkNode(parent)
      ? parent
      : null;
  return {
    block,
    bold: selection.hasFormat("bold"),
    italic: selection.hasFormat("italic"),
    underline: selection.hasFormat("underline"),
    strikethrough: selection.hasFormat("strikethrough"),
    link: linkNode ? linkNode.getURL() : null,
  };
}

function $selectedBlocks(): ElementNode[] {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return [];
  const blocks = new Set<ElementNode>();
  for (const node of [selection.anchor.getNode(), ...selection.getNodes()]) {
    const top = $isRootOrShadowRoot(node) ? null : node.getTopLevelElement();
    if ($isElementNode(top)) blocks.add(top);
  }
  return [...blocks];
}

function $replaceBlocks(create: () => ElementNode) {
  const selection = $getSelection();
  const anchorKey = $isRangeSelection(selection) ? selection.anchor.key : null;
  for (const block of $selectedBlocks()) {
    if ($isListNode(block)) continue;
    const next = create();
    block.replace(next, true);
    // A selection on the old (empty) block itself would point nowhere.
    if (block.getKey() === anchorKey) next.selectEnd();
  }
}

export function setBlockType(
  editor: LexicalEditor,
  target: BlockType,
  current: BlockType,
) {
  const toggleOff = target === current;
  if (target === "bullet" || target === "number" || target === "check") {
    if (toggleOff) {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
      return;
    }
    editor.dispatchCommand(
      target === "bullet"
        ? INSERT_UNORDERED_LIST_COMMAND
        : target === "number"
          ? INSERT_ORDERED_LIST_COMMAND
          : INSERT_CHECK_LIST_COMMAND,
      undefined,
    );
    return;
  }
  editor.update(() => {
    if (toggleOff || target === "paragraph") {
      $replaceBlocks(() => $createParagraphNode());
    } else if (target === "quote") {
      $replaceBlocks(() => $createQuoteNode());
    } else {
      $replaceBlocks(() => $createHeadingNode(target));
    }
  });
}

/** Links to http(s), mailto or a bare domain (which gets https://). */
export function normaliseLinkUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^(https?:|mailto:)/i.test(text)) return text;
  if (/^[\w-]+(\.[\w-]+)+(\/|$|\?|#)/.test(text)) return `https://${text}`;
  return null;
}

/** Links the selected text, or inserts the URL as a link at the caret. */
export function setLink(editor: LexicalEditor, url: string | null) {
  editor.update(() => {
    const selection = $getSelection();
    if (url && $isRangeSelection(selection) && selection.isCollapsed()) {
      const parent = selection.anchor.getNode().getParent();
      if ($isLinkNode(parent)) {
        parent.setURL(url);
        return;
      }
      const link = $createLinkNode(url);
      link.append($createTextNode(url));
      selection.insertNodes([link]);
      return;
    }
    editor.dispatchCommand(TOGGLE_LINK_COMMAND, url);
  });
}
