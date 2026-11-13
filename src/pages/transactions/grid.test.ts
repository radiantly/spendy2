import { describe, expect, it } from "vitest";
import {
  adding,
  areas,
  bounds,
  cellAtPoint,
  clampSelection,
  collapsed,
  columnCells,
  contains,
  covering,
  covers,
  extend,
  extendTo,
  isRange,
  move,
  ranging,
  rowsCovered,
  sameSelection,
  tab,
  target,
  type Direction,
  type GridLayout,
  type Motion,
} from "./grid.ts";

const SIZE = { rows: 10, columns: 4 };
const at = (row: number, column: number) => ({ row, column });
const step = (direction: Direction): Motion => ({ kind: "step", direction });

describe("move", () => {
  it("moves the active cell one step", () => {
    expect(move(collapsed(at(2, 1)), step("down"), SIZE)).toEqual(collapsed(at(3, 1)));
    expect(move(collapsed(at(2, 1)), step("up"), SIZE)).toEqual(collapsed(at(1, 1)));
    expect(move(collapsed(at(2, 1)), step("left"), SIZE)).toEqual(collapsed(at(2, 0)));
    expect(move(collapsed(at(2, 1)), step("right"), SIZE)).toEqual(collapsed(at(2, 2)));
  });

  it("stops at the edges", () => {
    expect(move(collapsed(at(0, 0)), step("up"), SIZE)).toEqual(collapsed(at(0, 0)));
    expect(move(collapsed(at(0, 0)), step("left"), SIZE)).toEqual(collapsed(at(0, 0)));
    expect(move(collapsed(at(9, 3)), step("down"), SIZE)).toEqual(collapsed(at(9, 3)));
    expect(move(collapsed(at(9, 3)), step("right"), SIZE)).toEqual(collapsed(at(9, 3)));
  });

  it("drops a range, moving from the active cell rather than the head", () => {
    expect(move(ranging(at(2, 1), at(5, 3)), step("down"), SIZE)).toEqual(collapsed(at(3, 1)));
  });
});

describe("target", () => {
  const from = at(4, 1);

  it("jumps to the grid's edge with Ctrl+arrows", () => {
    expect(target(from, { kind: "edge", direction: "up" }, SIZE)).toEqual(at(0, 1));
    expect(target(from, { kind: "edge", direction: "down" }, SIZE)).toEqual(at(9, 1));
    expect(target(from, { kind: "edge", direction: "left" }, SIZE)).toEqual(at(4, 0));
    expect(target(from, { kind: "edge", direction: "right" }, SIZE)).toEqual(at(4, 3));
  });

  it("moves a page of rows, stopping at the edges", () => {
    expect(target(from, { kind: "rows", count: 3 }, SIZE)).toEqual(at(7, 1));
    expect(target(from, { kind: "rows", count: -3 }, SIZE)).toEqual(at(1, 1));
    expect(target(from, { kind: "rows", count: 30 }, SIZE)).toEqual(at(9, 1));
    expect(target(from, { kind: "rows", count: -30 }, SIZE)).toEqual(at(0, 1));
  });

  it("goes to the start or end of the row with Home and End", () => {
    expect(target(from, { kind: "rowStart" }, SIZE)).toEqual(at(4, 0));
    expect(target(from, { kind: "rowEnd" }, SIZE)).toEqual(at(4, 3));
  });

  it("goes to the grid's first or last cell with Ctrl+Home and Ctrl+End", () => {
    expect(target(from, { kind: "gridStart" }, SIZE)).toEqual(at(0, 0));
    expect(target(from, { kind: "gridEnd" }, SIZE)).toEqual(at(9, 3));
  });
});

describe("tab", () => {
  it("moves along the row", () => {
    expect(tab(collapsed(at(2, 1)), false, SIZE)).toEqual(collapsed(at(2, 2)));
    expect(tab(collapsed(at(2, 1)), true, SIZE)).toEqual(collapsed(at(2, 0)));
  });

  it("wraps from the end of a row to the start of the next, and back", () => {
    expect(tab(collapsed(at(2, 3)), false, SIZE)).toEqual(collapsed(at(3, 0)));
    expect(tab(collapsed(at(3, 0)), true, SIZE)).toEqual(collapsed(at(2, 3)));
  });

  it("stops at the grid's first and last cell", () => {
    expect(tab(collapsed(at(0, 0)), true, SIZE)).toEqual(collapsed(at(0, 0)));
    expect(tab(collapsed(at(9, 3)), false, SIZE)).toEqual(collapsed(at(9, 3)));
  });

  it("drops a range, moving from the active cell", () => {
    expect(tab(ranging(at(2, 1), at(5, 3)), false, SIZE)).toEqual(collapsed(at(2, 2)));
  });
});

describe("clampSelection", () => {
  it("keeps a selection that fits", () => {
    const selection = ranging(at(2, 1), at(5, 3));
    expect(clampSelection(selection, SIZE)).toBe(selection);
  });

  it("moves cells past the last row or column onto it", () => {
    expect(clampSelection(ranging(at(12, 1), at(3, 6)), SIZE)).toEqual(ranging(at(9, 1), at(3, 3)));
  });

  it("selects nothing in a grid without cells", () => {
    expect(clampSelection(collapsed(at(0, 0)), { rows: 0, columns: 4 })).toBeNull();
  });
});

describe("extend", () => {
  it("moves the head and keeps the active cell", () => {
    const once = extend(collapsed(at(2, 1)), step("down"), SIZE);
    expect(once).toEqual(ranging(at(2, 1), at(3, 1)));
    expect(extend(once, step("right"), SIZE)).toEqual(ranging(at(2, 1), at(3, 2)));
  });

  it("can shrink back to the active cell", () => {
    const selection = extend(extend(collapsed(at(2, 1)), step("down"), SIZE), step("up"), SIZE);
    expect(isRange(selection)).toBe(false);
  });

  it("stops at the edges", () => {
    expect(extend(collapsed(at(0, 0)), step("up"), SIZE)).toEqual(collapsed(at(0, 0)));
  });
});

describe("bounds", () => {
  it("covers the cells between the active cell and the head, whichever way round", () => {
    const expected = { top: 1, bottom: 4, left: 0, right: 2 };
    expect(bounds(ranging(at(1, 0), at(4, 2)))).toEqual(expected);
    expect(bounds(ranging(at(4, 2), at(1, 0)))).toEqual(expected);
    expect(bounds(ranging(at(1, 2), at(4, 0)))).toEqual(expected);
  });

  it("gives the rows a selection covers, top to bottom, whichever way round", () => {
    expect(rowsCovered(ranging(at(4, 2), at(2, 0)))).toEqual([2, 3, 4]);
    expect(rowsCovered(collapsed(at(3, 1)))).toEqual([3]);
  });

  it("knows which cells it contains", () => {
    const area = bounds(ranging(at(1, 0), at(4, 2)));

    expect(contains(area, at(1, 0))).toBe(true);
    expect(contains(area, at(4, 2))).toBe(true);
    expect(contains(area, at(5, 2))).toBe(false);
    expect(contains(area, at(2, 3))).toBe(false);
  });
});

describe("several ranges", () => {
  /** Rows 1 to 2 of columns 0 to 1, then row 5's column 3 added, the active cell there. */
  const two = () => adding(ranging(at(1, 0), at(2, 1)), at(5, 3));

  it("adds a range of one cell, the active cell there, keeping the range it was in", () => {
    expect(two()).toEqual({
      active: at(5, 3),
      head: at(5, 3),
      earlier: [{ from: at(1, 0), to: at(2, 1) }],
    });
  });

  it("keeps the ranges in the order they were added", () => {
    expect(adding(two(), at(8, 2)).earlier).toEqual([
      { from: at(1, 0), to: at(2, 1) },
      { from: at(5, 3), to: at(5, 3) },
    ]);
  });

  it("is a range though the active cell's is one cell", () => {
    expect(isRange(two())).toBe(true);
    expect(isRange(adding(collapsed(at(1, 0)), at(1, 0)))).toBe(true);
  });

  it("extends the active cell's range, keeping the earlier ones", () => {
    const extended = extend(two(), step("up"), SIZE);

    expect(extended).toEqual({ ...two(), head: at(4, 3) });
    expect(extendTo(two(), at(7, 2))).toEqual({ ...two(), head: at(7, 2) });
  });

  it("drops every range when the active cell moves, or with Tab", () => {
    expect(move(two(), step("left"), SIZE)).toEqual(collapsed(at(5, 2)));
    expect(tab(two(), false, SIZE)).toEqual(collapsed(at(6, 0)));
  });

  it("gives each range's cells, the active cell's last, which `bounds` is of alone", () => {
    const extended = extendTo(two(), at(6, 2));

    expect(areas(extended)).toEqual([
      { top: 1, bottom: 2, left: 0, right: 1 },
      { top: 5, bottom: 6, left: 2, right: 3 },
    ]);
    expect(bounds(extended)).toEqual({ top: 5, bottom: 6, left: 2, right: 3 });
    expect(areas(collapsed(at(3, 1)))).toEqual([{ top: 3, bottom: 3, left: 1, right: 1 }]);
  });

  it("covers the cells of any of its ranges, not those between them", () => {
    expect(covers(two(), at(2, 1))).toBe(true);
    expect(covers(two(), at(5, 3))).toBe(true);
    expect(covers(two(), at(3, 1))).toBe(false);
    expect(covers(two(), at(5, 0))).toBe(false);
  });

  it("gives the rows its ranges cover top to bottom, each once though ranges overlap", () => {
    // Added below, then above, then over rows already covered.
    const selection = adding(adding(two(), at(0, 2)), at(2, 3));

    expect(rowsCovered(extendTo(selection, at(1, 3)))).toEqual([0, 1, 2, 5]);
  });

  it("moves the earlier ranges' cells past the grid's edges onto them too", () => {
    const selection = adding(ranging(at(8, 0), at(12, 6)), at(11, 1));

    expect(clampSelection(selection, SIZE)).toEqual({
      active: at(9, 1),
      head: at(9, 1),
      earlier: [{ from: at(8, 0), to: at(9, 3) }],
    });
    expect(clampSelection(two(), SIZE)).toEqual(two());
  });

  it("keeps a selection whose ranges all fit as it is", () => {
    const selection = two();

    expect(clampSelection(selection, SIZE)).toBe(selection);
  });
});

describe("covering", () => {
  it("is null for no cells", () => {
    expect(covering([])).toBeNull();
  });

  it("is just the cell for one", () => {
    expect(covering([at(3, 2)])).toEqual(collapsed(at(3, 2)));
  });

  it("spans the cells, active at the top left, in any order", () => {
    expect(covering([at(4, 1), at(2, 3), at(5, 2)])).toEqual(ranging(at(2, 1), at(5, 3)));
  });

  it("handles more cells than a function takes arguments", () => {
    const cells = Array.from({ length: 500_000 }, (_, row) => at(row, row % 3));

    expect(covering(cells)).toEqual(ranging(at(0, 0), at(499_999, 2)));
  });
});

describe("sameSelection", () => {
  it("is so for the same ranges with the same cell active", () => {
    expect(sameSelection(ranging(at(1, 2), at(3, 2)), ranging(at(1, 2), at(3, 2)))).toBe(true);
    expect(
      sameSelection(
        adding(ranging(at(1, 2), at(3, 2)), at(5, 1)),
        adding(ranging(at(1, 2), at(3, 2)), at(5, 1)),
      ),
    ).toBe(true);
  });

  it("isn't for another active cell, head or earlier range", () => {
    const selection = adding(ranging(at(1, 2), at(3, 2)), at(5, 1));

    expect(sameSelection(selection, adding(ranging(at(1, 2), at(3, 2)), at(6, 1)))).toBe(false);
    expect(sameSelection(selection, extendTo(selection, at(6, 1)))).toBe(false);
    expect(sameSelection(selection, adding(ranging(at(1, 2), at(4, 2)), at(5, 1)))).toBe(false);
    expect(sameSelection(selection, collapsed(at(5, 1)))).toBe(false);
  });

  it("isn't for the same cells selected from the other end", () => {
    // Another cell is active, which what's worked out from a selection can depend on.
    expect(sameSelection(ranging(at(1, 2), at(3, 2)), ranging(at(3, 2), at(1, 2)))).toBe(false);
  });
});

describe("columnCells", () => {
  it("is the one cell's column and row", () => {
    expect(columnCells(collapsed(at(3, 2)))).toEqual({ column: 2, rows: [3] });
  });

  it("is a range's rows, top to bottom, whichever end it was selected from", () => {
    expect(columnCells(ranging(at(4, 2), at(2, 2)))).toEqual({ column: 2, rows: [2, 3, 4] });
  });

  it("counts a row once, though several ranges cover it", () => {
    const selection = extendTo(adding(ranging(at(1, 2), at(3, 2)), at(6, 2)), at(2, 2));

    expect(columnCells(selection)).toEqual({ column: 2, rows: [1, 2, 3, 4, 5, 6] });
  });

  it("is null for a range across columns", () => {
    expect(columnCells(ranging(at(1, 2), at(3, 3)))).toBeNull();
  });

  it("is null when an earlier range is in another column", () => {
    expect(columnCells(adding(ranging(at(1, 1), at(3, 1)), at(5, 2)))).toBeNull();
    expect(columnCells(adding(collapsed(at(1, 2)), at(5, 1)))).toBeNull();
  });
});

describe("cellAtPoint", () => {
  // Rows start at y=100, 20px each; columns at x=10, 60, 110, 200.
  const layout: GridLayout = { top: 100, rowHeight: 20, columnLefts: [10, 60, 110, 200] };

  it("finds the cell under the point", () => {
    expect(cellAtPoint(layout, SIZE, 10, 100)).toEqual(at(0, 0));
    expect(cellAtPoint(layout, SIZE, 59, 119)).toEqual(at(0, 0));
    expect(cellAtPoint(layout, SIZE, 60, 120)).toEqual(at(1, 1));
    expect(cellAtPoint(layout, SIZE, 250, 175)).toEqual(at(3, 3));
  });

  it("counts a point outside the grid as the nearest cell", () => {
    expect(cellAtPoint(layout, SIZE, 0, 0)).toEqual(at(0, 0));
    expect(cellAtPoint(layout, SIZE, 5000, 5000)).toEqual(at(9, 3));
    expect(cellAtPoint(layout, SIZE, 80, 50)).toEqual(at(0, 1));
  });
});
