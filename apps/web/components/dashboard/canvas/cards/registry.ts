import type { ComponentType } from "react";

import type { LinkCardBodyProps } from "./link/LinkCardBody";
import type {
  CardBodyProps,
  LinkCardData,
  NoteData,
  SketchData,
  TableData,
  TodoData,
} from "./types";
import LinkCardBody from "./link/LinkCardBody";
import NoteCard from "./note/NoteCard";
import { noteToPlainText } from "./note/noteSerialization";
import SketchCard from "./sketch/SketchCard";
import TableCard from "./table/TableCard";
import { emptyTable, tableToPlainText } from "./table/tableOps";
import TodoCard from "./todo/TodoCard";
import { todoToPlainText } from "./todo/todoOps";

export interface CardRegistryEntry<
  D,
  P extends CardBodyProps<D> = CardBodyProps<D>,
> {
  Body: ComponentType<P>;
  defaultSize: { width: number; height: number };
  defaultData: () => D;
  /**
   * The card's text without formatting. Notes pass `content` too: it's the
   * only text of notes from before rich text.
   */
  toPlainText: (data: D, content?: string) => string;
}

export interface CardRegistry {
  note: CardRegistryEntry<NoteData>;
  todo: CardRegistryEntry<TodoData>;
  table: CardRegistryEntry<TableData>;
  sketch: CardRegistryEntry<SketchData>;
  bookmark: CardRegistryEntry<LinkCardData, LinkCardBodyProps>;
}

export type CardKind = keyof CardRegistry;

export const cardRegistry: CardRegistry = {
  note: {
    Body: NoteCard,
    defaultSize: { width: 240, height: 120 },
    defaultData: () => ({}),
    toPlainText: (data, content) => noteToPlainText(data, content),
  },
  todo: {
    Body: TodoCard,
    defaultSize: { width: 260, height: 140 },
    defaultData: () => ({ items: [] }),
    toPlainText: (data) => todoToPlainText(data),
  },
  table: {
    Body: TableCard,
    defaultSize: { width: 360, height: 140 },
    defaultData: () => emptyTable(3, 3),
    toPlainText: (data) => tableToPlainText(data),
  },
  sketch: {
    Body: SketchCard,
    defaultSize: { width: 320, height: 240 },
    defaultData: () => ({ strokes: [] }),
    toPlainText: () => "",
  },
  bookmark: {
    Body: LinkCardBody,
    defaultSize: { width: 260, height: 300 },
    defaultData: () => ({}),
    toPlainText: () => "",
  },
};

/** The "Document" tool: a long-form note. */
export const documentCard = {
  defaultSize: { width: 280, height: 360 },
  defaultData: (): NoteData => ({ longForm: true }),
};

export function isCardKind(kind: string): kind is CardKind {
  return Object.prototype.hasOwnProperty.call(cardRegistry, kind);
}
