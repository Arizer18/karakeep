import { describe, expect, it } from "vitest";

import type { TableData } from "../types";
import {
  addTableColumn,
  addTableRow,
  emptyTable,
  MAX_TABLE_COLUMNS,
  normaliseTable,
  removeTableColumn,
  removeTableRow,
  setTableCell,
  tableToPlainText,
} from "./tableOps";

const t: TableData = {
  rows: [
    ["a", "b"],
    ["c", "d"],
  ],
};

describe("table operations", () => {
  it("makes an empty table", () => {
    expect(emptyTable(2, 3)).toEqual({
      rows: [
        ["", "", ""],
        ["", "", ""],
      ],
    });
  });

  it("sets a cell immutably", () => {
    const next = setTableCell(t, 1, 0, "x");
    expect(next.rows).toEqual([
      ["a", "b"],
      ["x", "d"],
    ]);
    expect(next.rows[0]).toBe(t.rows[0]);
    expect(t.rows[1][0]).toBe("c");
  });

  it("adds and removes rows", () => {
    expect(addTableRow(t, 1).rows).toEqual([
      ["a", "b"],
      ["", ""],
      ["c", "d"],
    ]);
    expect(addTableRow(t, 99).rows.at(-1)).toEqual(["", ""]);
    expect(removeTableRow(t, 0).rows).toEqual([["c", "d"]]);
    const one = { rows: [["only"]] };
    expect(removeTableRow(one, 0)).toBe(one);
  });

  it("adds and removes columns", () => {
    expect(addTableColumn(t, 1).rows).toEqual([
      ["a", "", "b"],
      ["c", "", "d"],
    ]);
    expect(addTableColumn(t, 0).rows[0]).toEqual(["", "a", "b"]);
    expect(removeTableColumn(t, 1).rows).toEqual([["a"], ["c"]]);
    const wide = emptyTable(1, MAX_TABLE_COLUMNS);
    expect(addTableColumn(wide, 0)).toBe(wide);
    expect(removeTableColumn({ rows: [["x"]] }, 0).rows).toEqual([["x"]]);
  });

  it("repairs ragged or malformed rows", () => {
    expect(
      normaliseTable({
        rows: [["a"], ["b", "c", 4], "x"],
      } as unknown as TableData).rows,
    ).toEqual([
      ["a", "", ""],
      ["b", "c", ""],
      ["", "", ""],
    ]);
    expect(normaliseTable(undefined).rows).toEqual([[""]]);
  });

  it("exports a markdown table", () => {
    expect(
      tableToPlainText({
        rows: [
          ["Name", "Note"],
          ["a|b", "line\nbreak"],
        ],
      }),
    ).toBe("| Name | Note |\n| --- | --- |\n| a\\|b | line break |");
    expect(tableToPlainText(emptyTable())).toBe("");
  });
});
