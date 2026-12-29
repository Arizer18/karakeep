"use client";

import type { LucideIcon } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import {
  BetweenHorizontalStart,
  BetweenVerticalStart,
  Columns3,
  Rows3,
} from "lucide-react";

import type { CardBodyProps, TableData } from "../types";
import AutoTextarea from "../AutoTextarea";
import { cardBackgroundClass, resolveCardColor } from "../cardColors";
import { useCardDraft, useReportHeight } from "../useCardDraft";
import {
  addTableColumn,
  addTableRow,
  columnCount,
  normaliseTable,
  removeTableColumn,
  removeTableRow,
  setTableCell,
  tableToPlainText,
} from "./tableOps";

interface Cell {
  row: number;
  column: number;
}

export default function TableCard({
  data,
  style,
  editing,
  readOnly,
  onChange,
  onRequestHeight,
  onExitEdit,
}: CardBodyProps<TableData>) {
  const { t } = useTranslation();
  const normalised = useMemo(() => normaliseTable(data), [data]);
  const canEdit = editing && !readOnly;
  const [table, setTable] = useCardDraft(normalised, editing, (next) =>
    onChange({ data: next, content: tableToPlainText(next) }),
  );
  const [active, setActive] = useState<Cell>({ row: 0, column: 0 });
  const pendingFocus = useRef<(Cell & { at: "start" | "end" }) | null>(null);
  const cells = useRef(new Map<string, HTMLTextAreaElement>());
  const measureRef = useRef<HTMLDivElement>(null);
  const color = resolveCardColor(style.color);
  const columns = columnCount(table);

  useReportHeight(measureRef, onRequestHeight);

  useLayoutEffect(() => {
    if (canEdit) pendingFocus.current = { row: 0, column: 0, at: "end" };
  }, [canEdit]);

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    const el = cells.current.get(`${target.row}:${target.column}`);
    if (!el) return;
    pendingFocus.current = null;
    el.focus({ preventScroll: true });
    const pos = target.at === "start" ? 0 : el.value.length;
    el.setSelectionRange(pos, pos);
  });

  const focusCell = (row: number, column: number, at: "start" | "end") => {
    pendingFocus.current = { row, column, at };
    setActive({ row, column });
  };

  const onCellKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    row: number,
    column: number,
  ) => {
    const el = e.currentTarget;
    const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
    const atEnd =
      el.selectionStart === el.value.length &&
      el.selectionEnd === el.value.length;
    const lastRow = table.rows.length - 1;
    const lastColumn = columns - 1;
    const go = (r: number, c: number, at: "start" | "end") => {
      e.preventDefault();
      focusCell(r, c, at);
      // Re-render so the pending focus is applied.
      setActive({ row: r, column: c });
    };
    if (e.key === "Escape") {
      e.preventDefault();
      onExitEdit();
    } else if (e.key === "Tab") {
      if (e.shiftKey) {
        if (column > 0) go(row, column - 1, "end");
        else if (row > 0) go(row - 1, lastColumn, "end");
        else e.preventDefault();
      } else if (column < lastColumn) {
        go(row, column + 1, "end");
      } else if (row < lastRow) {
        go(row + 1, 0, "end");
      } else {
        // Tab in the last cell adds a row, as in spreadsheets.
        e.preventDefault();
        const next = addTableRow(table, table.rows.length);
        if (next !== table) {
          setTable(next);
          focusCell(row + 1, 0, "end");
        }
      }
    } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      if (row < lastRow) go(row + 1, column, "end");
      else {
        e.preventDefault();
        const next = addTableRow(table, table.rows.length);
        if (next !== table) {
          setTable(next);
          focusCell(row + 1, column, "end");
        }
      }
    } else if (e.key === "ArrowLeft" && atStart && column > 0) {
      go(row, column - 1, "end");
    } else if (e.key === "ArrowRight" && atEnd && column < lastColumn) {
      go(row, column + 1, "start");
    } else if (
      e.key === "ArrowUp" &&
      row > 0 &&
      !el.value.slice(0, el.selectionStart).includes("\n")
    ) {
      go(row - 1, column, "end");
    } else if (
      e.key === "ArrowDown" &&
      row < lastRow &&
      !el.value.slice(el.selectionEnd).includes("\n")
    ) {
      go(row + 1, column, "end");
    }
  };

  const action = (
    Icon: LucideIcon,
    label: string,
    run: () => void,
    disabled = false,
  ) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className="flex h-7 items-center gap-1 rounded-md px-1.5 text-xs opacity-70 hover:bg-black/10 hover:opacity-100 disabled:opacity-30 dark:hover:bg-white/10"
    >
      <Icon className="size-3.5" />
      <span className="max-sm:hidden">{label}</span>
    </button>
  );

  const row = Math.min(active.row, table.rows.length - 1);
  const column = Math.min(active.column, columns - 1);

  return (
    <div
      data-card-body="table"
      className={cn("size-full overflow-hidden", cardBackgroundClass(color))}
      onPointerDown={(e) => canEdit && e.stopPropagation()}
      onDoubleClick={(e) => canEdit && e.stopPropagation()}
    >
      <div ref={measureRef} className="p-2 text-sm">
        <table className="w-full table-fixed border-collapse">
          <tbody>
            {table.rows.map((cellsInRow, r) => (
              <tr key={r} className={cn(r === 0 && "font-semibold")}>
                {cellsInRow.map((text, c) => (
                  <td
                    key={c}
                    className={cn(
                      "border border-black/15 p-0 align-top dark:border-white/20",
                      r === 0 && "bg-black/[0.04] dark:bg-white/[0.06]",
                      canEdit &&
                        r === row &&
                        c === column &&
                        "outline outline-2 -outline-offset-2 outline-primary",
                    )}
                  >
                    {canEdit ? (
                      <AutoTextarea
                        ref={(el) => {
                          const key = `${r}:${c}`;
                          if (el) cells.current.set(key, el);
                          else cells.current.delete(key);
                        }}
                        value={text}
                        maxLength={1000}
                        aria-label={t("canvases.cards.table_cell", {
                          row: r + 1,
                          column: c + 1,
                        })}
                        className="px-2 py-1 leading-5"
                        onFocus={() => setActive({ row: r, column: c })}
                        onChange={(e) =>
                          setTable(setTableCell(table, r, c, e.target.value))
                        }
                        onKeyDown={(e) => onCellKeyDown(e, r, c)}
                      />
                    ) : (
                      <div className="min-h-7 whitespace-pre-wrap break-words px-2 py-1 leading-5">
                        {text}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {canEdit && (
          <div
            role="toolbar"
            aria-label={t("canvases.cards.table_actions")}
            className="mt-1.5 flex flex-wrap gap-0.5"
          >
            {action(BetweenHorizontalStart, t("canvases.cards.add_row"), () => {
              setTable(addTableRow(table, row + 1));
              focusCell(row + 1, column, "end");
            })}
            {action(
              BetweenVerticalStart,
              t("canvases.cards.add_column"),
              () => {
                setTable(addTableColumn(table, column + 1));
                focusCell(row, column + 1, "end");
              },
            )}
            {action(
              Rows3,
              t("canvases.cards.remove_row"),
              () => {
                setTable(removeTableRow(table, row));
                focusCell(Math.max(0, row - 1), column, "end");
              },
              table.rows.length <= 1,
            )}
            {action(
              Columns3,
              t("canvases.cards.remove_column"),
              () => {
                setTable(removeTableColumn(table, column));
                focusCell(row, Math.max(0, column - 1), "end");
              },
              columns <= 1,
            )}
          </div>
        )}
      </div>
    </div>
  );
}
