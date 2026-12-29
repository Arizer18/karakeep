import type { TableData } from "../types";
import { capContent } from "../types";

export const MAX_TABLE_ROWS = 100;
export const MAX_TABLE_COLUMNS = 20;
export const MAX_TABLE_CELL = 1000;

export function emptyTable(rows = 3, columns = 3): TableData {
  return {
    rows: Array.from({ length: rows }, () =>
      Array.from({ length: columns }, () => ""),
    ),
  };
}

/** Data from storage, made rectangular and safe to render. */
export function normaliseTable(
  data: Partial<TableData> | undefined,
): TableData {
  const raw = Array.isArray(data?.rows) ? data.rows : [];
  const rows = raw
    .slice(0, MAX_TABLE_ROWS)
    .map((row) =>
      (Array.isArray(row) ? row : [])
        .slice(0, MAX_TABLE_COLUMNS)
        .map((cell) => (typeof cell === "string" ? cell : "")),
    );
  const columns = Math.max(1, ...rows.map((r) => r.length));
  if (rows.length === 0) rows.push([]);
  return {
    rows: rows.map((r) =>
      r.length === columns
        ? r
        : [...r, ...Array.from({ length: columns - r.length }, () => "")],
    ),
  };
}

export function columnCount(data: TableData) {
  return data.rows[0]?.length ?? 0;
}

export function setTableCell(
  data: TableData,
  row: number,
  column: number,
  text: string,
): TableData {
  return {
    rows: data.rows.map((r, ri) =>
      ri === row
        ? r.map((c, ci) => (ci === column ? text.slice(0, MAX_TABLE_CELL) : c))
        : r,
    ),
  };
}

/** Adds an empty row at `index` (clamped). */
export function addTableRow(data: TableData, index: number): TableData {
  if (data.rows.length >= MAX_TABLE_ROWS) return data;
  const rows = [...data.rows];
  const at = Math.max(0, Math.min(index, rows.length));
  rows.splice(
    at,
    0,
    Array.from({ length: columnCount(data) }, () => ""),
  );
  return { rows };
}

export function removeTableRow(data: TableData, index: number): TableData {
  if (data.rows.length <= 1) return data;
  return { rows: data.rows.filter((_, i) => i !== index) };
}

/** Adds an empty column at `index` (clamped). */
export function addTableColumn(data: TableData, index: number): TableData {
  if (columnCount(data) >= MAX_TABLE_COLUMNS) return data;
  const at = Math.max(0, Math.min(index, columnCount(data)));
  return {
    rows: data.rows.map((r) => {
      const next = [...r];
      next.splice(at, 0, "");
      return next;
    }),
  };
}

export function removeTableColumn(data: TableData, index: number): TableData {
  if (columnCount(data) <= 1) return data;
  return { rows: data.rows.map((r) => r.filter((_, i) => i !== index)) };
}

function escapeCell(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

/** A markdown table for `content`: searchable, and readable by old clients. */
export function tableToPlainText(data: TableData | undefined) {
  const table = normaliseTable(data);
  if (table.rows.every((r) => r.every((c) => !c.trim()))) return "";
  const line = (r: string[]) => `| ${r.map(escapeCell).join(" | ")} |`;
  const [head, ...body] = table.rows;
  const lines = [
    line(head),
    `| ${head.map(() => "---").join(" | ")} |`,
    ...body.map(line),
  ];
  return capContent(lines.join("\n"));
}
