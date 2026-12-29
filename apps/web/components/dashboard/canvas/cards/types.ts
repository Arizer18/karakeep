import type { SerializedEditorState } from "lexical";

import type { CardColor } from "./cardColors";

// The contract between the canvas frame (placement, selection, saving) and
// the card bodies in this folder. Bodies are uncontrolled while editing: they
// keep their own draft and only report changes through `onChange`.

export interface CardStyle {
  color?: CardColor;
  locked?: boolean;
  collapsed?: boolean;
  rotation?: number;
  hide?: {
    image?: boolean;
    title?: boolean;
    url?: boolean;
    description?: boolean;
    source?: boolean;
  };
  caption?: string;
}

export interface CardBodyItem {
  id: string;
  kind: string;
  content: string;
  width: number;
  height: number;
}

export interface CardChange<D> {
  data?: D;
  content?: string;
  style?: Partial<CardStyle>;
}

export interface CardBodyProps<D> {
  item: CardBodyItem;
  data: D;
  style: CardStyle;
  /** True while this card is in edit mode (double-click / Enter). */
  editing: boolean;
  readOnly?: boolean;
  /** Debounced by the save queue. Apply it to the item state right away. */
  onChange: (patch: CardChange<D>) => void;
  /** The height the content needs, for auto-height cards. */
  onRequestHeight?: (h: number) => void;
  onExitEdit: () => void;
}

export interface NoteData {
  /** Lexical serialized editor state. Absent for notes made before rich text. */
  doc?: SerializedEditorState;
  /** Shown as a document card and edited in the wide document view. */
  longForm?: boolean;
}

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
}

export interface TodoData {
  title?: string;
  items: TodoItem[];
}

export interface TableData {
  rows: string[][];
}

/** A point: x, y in the sketch's coordinate space, pressure 0..1. */
export type SketchPoint = [number, number, number];

export interface SketchStroke {
  points: SketchPoint[];
  color: string;
  /** Pen size 1-4. */
  size: number;
}

export interface SketchData {
  strokes: SketchStroke[];
  /**
   * The coordinate space the strokes were drawn in (the card's size when the
   * first stroke was drawn). The drawing scales with the card.
   */
  width?: number;
  height?: number;
}

/** Bookmark cards keep their data on the bookmark; nothing is stored here. */
export type LinkCardData = Record<string, never>;

/** The longest `content` the canvas API accepts. */
export const MAX_CARD_CONTENT_LENGTH = 20000;

export function capContent(text: string) {
  return text.length > MAX_CARD_CONTENT_LENGTH
    ? text.slice(0, MAX_CARD_CONTENT_LENGTH)
    : text;
}
