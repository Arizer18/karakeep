"use client";

// Card bodies by kind. The frame (position, selection, handles) is
// CanvasItemView's; a body draws and edits the card's content. Notes, to-dos,
// tables, sketches and links come from ./cards; column and board bodies wrap
// its presentational parts with what the workspace knows.

import { createContext, useContext } from "react";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";

import type { BookmarkPreview } from "./bookmarkPreview";
import type { CanvasItemKind, CardStyle } from "./canvasTypes";
import type { CardBodyProps as BodyProps, SketchData } from "./cards";
import {
  BoardCardBody,
  cardRegistry,
  ColumnHeader,
  documentCard,
  ImageAnnotationLayer,
  LinkCardBody,
} from "./cards";

/** The props the frame gives every body. */
export type CardBodyProps = Omit<
  BodyProps<Record<string, unknown>>,
  "item" | "style"
> & {
  item: BodyProps<unknown>["item"] & {
    bookmarkId: string | null;
    childCount?: number;
  };
  style: CardStyle;
};

export interface CardRegistryEntry {
  Body: React.ComponentType<CardBodyProps>;
  defaultSize: { width: number; height: number };
  defaultData: () => Record<string, unknown>;
  toPlainText: (data: Record<string, unknown>, content: string) => string;
  /**
   * The card's height follows its content (see onRequestHeight in the
   * workspace).
   */
  autoHeight?: boolean;
}

/** What card bodies need from the workspace beyond their own item. */
export interface CanvasCardContextValue {
  /** By bookmark id. bookmark: undefined while loading. */
  previews: Map<
    string,
    { bookmark?: ZBookmark; preview?: BookmarkPreview; missing: boolean }
  >;
  boards: Map<string, { name: string; itemCount: number }>;
}

export const CanvasCardContext = createContext<CanvasCardContextValue>({
  previews: new Map(),
  boards: new Map(),
});

// Elements inside a card that keep their own pointer behaviour instead of
// moving the card: native controls, editable text and anything marked.
export const INTERACTIVE_SELECTOR =
  "a,button,input,textarea,select,[contenteditable=true],[data-canvas-interactive],[data-card-interactive]";

function BookmarkBody(props: CardBodyProps) {
  const { previews } = useContext(CanvasCardContext);
  const entry = props.item.bookmarkId
    ? previews.get(props.item.bookmarkId)
    : undefined;
  const bookmark = entry?.missing ? null : entry?.bookmark;
  const isImage =
    bookmark?.content.type === "asset" &&
    bookmark.content.assetType === "image";
  const annotation = props.data.annotation as SketchData | undefined;
  return (
    <div className="relative size-full">
      <LinkCardBody
        {...props}
        style={props.style as BodyProps<unknown>["style"]}
        onChange={(patch) => props.onChange({ style: patch.style })}
        data={{}}
        bookmark={bookmark}
        bookmarkMissing={entry?.missing}
      />
      {isImage && (
        // Drawing over the image, in edit mode.
        <ImageAnnotationLayer
          annotation={annotation}
          width={props.item.width}
          height={props.item.height}
          editing={props.editing}
          readOnly={props.readOnly}
          onChange={(a) =>
            props.onChange({ data: { ...props.data, annotation: a } })
          }
          onExitEdit={props.onExitEdit}
        />
      )}
    </div>
  );
}

/** Column header; the column's cards are drawn by the workspace. */
function ColumnBody({
  item,
  style,
  editing,
  readOnly,
  onChange,
  onExitEdit,
}: CardBodyProps) {
  return (
    <ColumnHeader
      title={item.content}
      count={item.childCount ?? 0}
      collapsed={!!style.collapsed}
      editing={editing}
      readOnly={readOnly}
      onTitleChange={(content) => onChange({ content })}
      onToggleCollapse={() =>
        onChange({ style: { collapsed: !style.collapsed } })
      }
      onExitEdit={onExitEdit}
    />
  );
}

function BoardBody({ data, style }: CardBodyProps) {
  const { boards } = useContext(CanvasCardContext);
  const board =
    typeof data.canvasId === "string" ? boards.get(data.canvasId) : undefined;
  return (
    <BoardCardBody
      name={board?.name ?? ""}
      itemCount={board?.itemCount}
      style={style as BodyProps<unknown>["style"]}
    />
  );
}

const text = (_: Record<string, unknown>, content: string) => content;
const fromCards = (e: object, autoHeight = false) => ({
  ...(e as CardRegistryEntry),
  autoHeight,
});

export const cardBodies: Record<
  Exclude<CanvasItemKind, "connector">,
  CardRegistryEntry
> = {
  note: fromCards(cardRegistry.note, true),
  todo: fromCards(cardRegistry.todo, true),
  table: fromCards(cardRegistry.table, true),
  sketch: fromCards(cardRegistry.sketch),
  bookmark: { ...fromCards(cardRegistry.bookmark), Body: BookmarkBody },
  column: {
    Body: ColumnBody,
    defaultSize: { width: 300, height: 120 },
    defaultData: () => ({}),
    toPlainText: text,
  },
  board: {
    Body: BoardBody,
    defaultSize: { width: 200, height: 170 },
    defaultData: () => ({}),
    toPlainText: text,
  },
};

/** The Document tool: a long-form note. */
export const documentBody = {
  defaultSize: documentCard.defaultSize,
  defaultData: () => documentCard.defaultData() as Record<string, unknown>,
};

/** Kinds whose body paints its own background. */
export const paintsOwnBackground = (kind: string) => kind !== "column";
