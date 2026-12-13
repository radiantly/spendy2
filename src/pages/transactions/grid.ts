/**
 * The spreadsheet selection: an active cell, and a range from it to a second
 * cell, the head. Keys on their own move the active cell; with Shift, and
 * dragging, they move the head, so the active cell stays where the range
 * started.
 *
 * It can have ranges apart from that one: those selected earlier, kept as
 * they were while another was added (see `adding`). They can overlap, and
 * cells can be taken out of them, leaving the pieces around (see `subtracting`).
 */

export type CellPosition = { row: number; column: number };

/** A rectangle of cells, by two opposite corners, whichever they are. */
export type CellRange = { from: CellPosition; to: CellPosition };

export type GridSelection = {
  active: CellPosition;
  head: CellPosition;
  /** The ranges selected before the active cell's, oldest first. */
  earlier: readonly CellRange[];
};

export type GridSize = { rows: number; columns: number };

export type Direction = "up" | "down" | "left" | "right";

/** The cells a selection covers, inclusive. */
export type Bounds = { top: number; bottom: number; left: number; right: number };

/**
 * Where a key moves to: one cell (arrows), to the grid's edge (Ctrl+arrows),
 * a number of rows (Page Up and Down), the row's first or last cell (Home,
 * End), or the grid's first or last cell (Ctrl+Home, Ctrl+End).
 */
export type Motion =
  | { kind: "step" | "edge"; direction: Direction }
  | { kind: "rows"; count: number }
  | { kind: "rowStart" | "rowEnd" | "gridStart" | "gridEnd" };

const STEPS: Record<Direction, CellPosition> = {
  up: { row: -1, column: 0 },
  down: { row: 1, column: 0 },
  left: { row: 0, column: -1 },
  right: { row: 0, column: 1 },
};

export function samePosition(a: CellPosition, b: CellPosition) {
  return a.row === b.row && a.column === b.column;
}

const NO_RANGES: readonly CellRange[] = [];

/** Just `cell`, with no range. */
export function collapsed(cell: CellPosition): GridSelection {
  return ranging(cell, cell);
}

/** The one range from `active` to `head`. */
export function ranging(active: CellPosition, head: CellPosition): GridSelection {
  return { active, head, earlier: NO_RANGES };
}

/**
 * `selection`'s ranges, with a new one of just `cell`: the active cell is
 * there now, and the range it was in is kept among the earlier ones.
 */
export function adding(selection: GridSelection, cell: CellPosition): GridSelection {
  return {
    active: cell,
    head: cell,
    earlier: [...selection.earlier, { from: selection.active, to: selection.head }],
  };
}

/**
 * `selection` without the cells of `range`. Each range that overlaps it is
 * left as the pieces around it, up to four: the rows above and below it,
 * the full width of the range, and the cells beside it, left and right.
 * Ranges apart from it are kept as they were.
 *
 * The active cell stays where it is if it's left, in the piece of its range
 * it's in, which has it as a corner. If it's removed, the most recent range
 * with cells left has the active cell at the first of them, reading across
 * then down: the first of the range's pieces is the active cell's range. If
 * nothing is left, it's `range.from`, the cell a press removing them started
 * on, alone.
 */
export function subtracting(selection: GridSelection, range: CellRange): GridSelection {
  const removed = boundsOf(range);
  const kept = selection.earlier.map((earlier) => remainder(earlier, removed));
  const pieces = remainder({ from: selection.active, to: selection.head }, removed);
  const own = pieces.findIndex((piece) => contains(boundsOf(piece), selection.active));
  if (own !== -1) {
    const earlier = kept.flat();
    const { from, to } = pieces[own]!;
    // The active cell is a corner of its piece: the head is the opposite one.
    const head = {
      row: from.row === selection.active.row ? to.row : from.row,
      column: from.column === selection.active.column ? to.column : from.column,
    };
    const others = pieces.filter((_, index) => index !== own);
    return { active: selection.active, head, earlier: [...earlier, ...others] };
  }
  const ranges = [...kept, pieces];
  const latest = ranges.findLastIndex((left) => left.length > 0);
  if (latest === -1) return collapsed(range.from);
  const [first, ...rest] = ranges[latest]!;
  return {
    active: first!.from,
    head: first!.to,
    earlier: ranges.flatMap((left, index) => (index === latest ? rest : left)),
  };
}

/**
 * The cells of `kept` that aren't in `removed`, as ranges from their top
 * left to their bottom right: `kept` itself if they don't overlap.
 */
function remainder(kept: CellRange, removed: Bounds): CellRange[] {
  const area = boundsOf(kept);
  const top = Math.max(area.top, removed.top);
  const bottom = Math.min(area.bottom, removed.bottom);
  const left = Math.max(area.left, removed.left);
  const right = Math.min(area.right, removed.right);
  if (top > bottom || left > right) return [kept];
  const pieces: Bounds[] = [
    { top: area.top, bottom: top - 1, left: area.left, right: area.right },
    { top, bottom, left: area.left, right: left - 1 },
    { top, bottom, left: right + 1, right: area.right },
    { top: bottom + 1, bottom: area.bottom, left: area.left, right: area.right },
  ];
  return pieces
    .filter((piece) => piece.top <= piece.bottom && piece.left <= piece.right)
    .map((piece) => ({
      from: { row: piece.top, column: piece.left },
      to: { row: piece.bottom, column: piece.right },
    }));
}

/** Whether `selection` is more than its active cell: a range from it, or other ranges. */
export function isRange(selection: GridSelection) {
  return !samePosition(selection.active, selection.head) || selection.earlier.length > 0;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function clampPosition(cell: CellPosition, size: GridSize): CellPosition {
  return {
    row: clamp(cell.row, 0, size.rows - 1),
    column: clamp(cell.column, 0, size.columns - 1),
  };
}

/**
 * `selection` within a grid of `size`, which may have shrunk since it was
 * made: cells past the edges move onto them. Null when there are no cells.
 */
export function clampSelection(selection: GridSelection, size: GridSize): GridSelection | null {
  if (size.rows === 0 || size.columns === 0) return null;
  const fits = (cell: CellPosition) => samePosition(cell, clampPosition(cell, size));
  if (
    fits(selection.active) &&
    fits(selection.head) &&
    selection.earlier.every(({ from, to }) => fits(from) && fits(to))
  )
    return selection;
  return {
    active: clampPosition(selection.active, size),
    head: clampPosition(selection.head, size),
    earlier: selection.earlier.map(({ from, to }) => ({
      from: clampPosition(from, size),
      to: clampPosition(to, size),
    })),
  };
}

/** Where `motion` goes from `cell`. Stops at the edges. */
export function target(cell: CellPosition, motion: Motion, size: GridSize): CellPosition {
  const last = { row: size.rows - 1, column: size.columns - 1 };
  switch (motion.kind) {
    case "step": {
      const delta = STEPS[motion.direction];
      return clampPosition({ row: cell.row + delta.row, column: cell.column + delta.column }, size);
    }
    case "edge": {
      const delta = STEPS[motion.direction];
      return clampPosition(
        {
          row: cell.row + delta.row * size.rows,
          column: cell.column + delta.column * size.columns,
        },
        size,
      );
    }
    case "rows":
      return clampPosition({ row: cell.row + motion.count, column: cell.column }, size);
    case "rowStart":
      return { row: cell.row, column: 0 };
    case "rowEnd":
      return { row: cell.row, column: last.column };
    case "gridStart":
      return { row: 0, column: 0 };
    case "gridEnd":
      return last;
  }
}

/** Moves the active cell, dropping every range. */
export function move(selection: GridSelection, motion: Motion, size: GridSize) {
  return collapsed(target(selection.active, motion, size));
}

/** Moves the head of the active cell's range, keeping the active cell and the earlier ranges. */
export function extend(selection: GridSelection, motion: Motion, size: GridSize): GridSelection {
  return extendTo(selection, target(selection.head, motion, size));
}

/** The active cell's range up to `head`, with the earlier ranges kept. */
export function extendTo(selection: GridSelection, head: CellPosition): GridSelection {
  return { ...selection, head };
}

/**
 * Where Tab moves the active cell, dropping every range: to the next cell,
 * or from the end of a row to the start of the next one. Shift+Tab goes
 * back the same way. Stops at the grid's first and last cell.
 */
export function tab(selection: GridSelection, backward: boolean, size: GridSize) {
  const index = selection.active.row * size.columns + selection.active.column;
  const next = clamp(index + (backward ? -1 : 1), 0, size.rows * size.columns - 1);
  return collapsed({ row: Math.floor(next / size.columns), column: next % size.columns });
}

function boundsOf({ from, to }: CellRange): Bounds {
  return {
    top: Math.min(from.row, to.row),
    bottom: Math.max(from.row, to.row),
    left: Math.min(from.column, to.column),
    right: Math.max(from.column, to.column),
  };
}

/** The cells of the active cell's range, apart from the earlier ones (see `areas`). */
export function bounds({ active, head }: GridSelection): Bounds {
  return boundsOf({ from: active, to: head });
}

/** The cells of each of `selection`'s ranges: the earlier ones, then the active cell's. */
export function areas(selection: GridSelection): Bounds[] {
  return [...selection.earlier.map(boundsOf), bounds(selection)];
}

/** Whether `cell` is in one of `selection`'s ranges. */
export function covers(selection: GridSelection, cell: CellPosition) {
  return areas(selection).some((area) => contains(area, cell));
}

/** Whether every cell of `area` is in one of `selection`'s ranges, whichever ones. */
export function coversAll(selection: GridSelection, area: Bounds) {
  const selected = areas(selection);
  for (let column = area.left; column <= area.right; column++)
    if (!spanCovered(rowsIn(selected, column), area.top, area.bottom)) return false;
  return true;
}

/** From `first` to `last`, inclusive. */
type Span = { first: number; last: number };

/**
 * The edge around the cells of several areas, as lines along the cells'
 * sides: where a selected cell meets one that isn't, or the grid's edge.
 * Areas that overlap or meet have one edge around them all.
 */
export type Outline = {
  /** Lines across columns `left` to `right`, along the top of `row` (the bottom of the one before). */
  across: { row: number; left: number; right: number }[];
  /** Lines down rows `top` to `bottom`, along the `side` of `column`, whose cells they edge. */
  down: { column: number; side: "left" | "right"; top: number; bottom: number }[];
};

/** The edge around `areas`' cells (see `Outline`), each line as long as it can be. */
export function outline(areas: readonly Bounds[]): Outline {
  const across: Outline["across"] = [];
  const rowLines = new Set(areas.flatMap(({ top, bottom }) => [top, bottom + 1]));
  for (const row of [...rowLines].sort((a, b) => a - b)) {
    const above = columnsIn(areas, row - 1);
    const below = columnsIn(areas, row);
    // Lines edging cells above and below meet, so they join.
    for (const { first, last } of merged([...without(above, below), ...without(below, above)]))
      across.push({ row, left: first, right: last });
  }

  const down: Outline["down"] = [];
  const columns = Math.max(-1, ...areas.map(({ right }) => right)) + 1;
  let before: Span[] = [];
  for (let column = 0; column <= columns; column++) {
    const after = rowsIn(areas, column);
    for (const { first, last } of without(before, after))
      down.push({ column: column - 1, side: "right", top: first, bottom: last });
    for (const { first, last } of without(after, before))
      down.push({ column, side: "left", top: first, bottom: last });
    before = after;
  }
  return { across, down };
}

/** The rows of `column` that `areas` cover. */
function rowsIn(areas: readonly Bounds[], column: number) {
  return merged(
    areas
      .filter(({ left, right }) => left <= column && column <= right)
      .map(({ top, bottom }) => ({ first: top, last: bottom })),
  );
}

/** The columns of `row` that `areas` cover. */
function columnsIn(areas: readonly Bounds[], row: number) {
  return merged(
    areas
      .filter(({ top, bottom }) => top <= row && row <= bottom)
      .map(({ left, right }) => ({ first: left, last: right })),
  );
}

/** `spans` as the fewest spans of the same numbers, in order: those overlapping or meeting join. */
function merged(spans: readonly Span[]): Span[] {
  const result: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.first - b.first)) {
    const previous = result.at(-1);
    if (previous && span.first <= previous.last + 1)
      previous.last = Math.max(previous.last, span.last);
    else result.push({ ...span });
  }
  return result;
}

/** The numbers of `spans` that aren't in `removed`; both as `merged` gives them. */
function without(spans: readonly Span[], removed: readonly Span[]): Span[] {
  const result: Span[] = [];
  for (const span of spans) {
    let first = span.first;
    for (const cut of removed) {
      if (cut.last < first || cut.first > span.last) continue;
      if (cut.first > first) result.push({ first, last: cut.first - 1 });
      first = cut.last + 1;
    }
    if (first <= span.last) result.push({ first, last: span.last });
  }
  return result;
}

/** Whether `spans`, as `merged` gives them, have every number from `first` to `last`. */
function spanCovered(spans: readonly Span[], first: number, last: number) {
  return spans.some((span) => span.first <= first && last <= span.last);
}

/** The indexes of the rows `selection`'s ranges cover, each once, top to bottom. */
export function rowsCovered(selection: GridSelection): number[] {
  const rows = new Set<number>();
  for (const { top, bottom } of areas(selection))
    for (let row = top; row <= bottom; row++) rows.add(row);
  return [...rows].sort((a, b) => a - b);
}

/** Whether two selections are the same ranges, in the same order, with the same cell active. */
export function sameSelection(a: GridSelection, b: GridSelection) {
  return (
    samePosition(a.active, b.active) &&
    samePosition(a.head, b.head) &&
    a.earlier.length === b.earlier.length &&
    a.earlier.every(
      (range, index) =>
        samePosition(range.from, b.earlier[index]!.from) &&
        samePosition(range.to, b.earlier[index]!.to),
    )
  );
}

/**
 * The column every cell of `selection`'s ranges is in, with their rows, each
 * once, top to bottom. Null when they're in several columns.
 */
export function columnCells(selection: GridSelection): { column: number; rows: number[] } | null {
  const column = selection.active.column;
  return areas(selection).every(({ left, right }) => left === column && right === column)
    ? { column, rows: rowsCovered(selection) }
    : null;
}

/** The smallest selection covering every one of `cells`, active at its top left. */
export function covering(cells: readonly CellPosition[]): GridSelection | null {
  const [first] = cells;
  if (first === undefined) return null;
  const area = { top: first.row, bottom: first.row, left: first.column, right: first.column };
  // Not Math.min(...): a whole column cleared is more cells than it takes arguments.
  for (const { row, column } of cells) {
    area.top = Math.min(area.top, row);
    area.bottom = Math.max(area.bottom, row);
    area.left = Math.min(area.left, column);
    area.right = Math.max(area.right, column);
  }
  return ranging({ row: area.top, column: area.left }, { row: area.bottom, column: area.right });
}

export function contains(area: Bounds, cell: CellPosition) {
  return (
    cell.row >= area.top &&
    cell.row <= area.bottom &&
    cell.column >= area.left &&
    cell.column <= area.right
  );
}

/**
 * Where the grid's cells are on screen, in viewport coordinates: the top of
 * the first row, the row height, and each column's left edge.
 */
export type GridLayout = { top: number; rowHeight: number; columnLefts: readonly number[] };

/**
 * The cell under a viewport point. A point outside the grid counts as the
 * nearest cell, so a drag past an edge keeps selecting along it.
 */
export function cellAtPoint(layout: GridLayout, size: GridSize, x: number, y: number) {
  let column = 0;
  while (column + 1 < layout.columnLefts.length && x >= layout.columnLefts[column + 1]!) column++;
  const row = Math.floor((y - layout.top) / layout.rowHeight);
  return clampPosition({ row, column }, size);
}
