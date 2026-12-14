import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useTable } from "@tanstack/react-table";
import { defaultRangeExtractor, useWindowVirtualizer, type Range } from "@tanstack/react-virtual";
import { toast } from "sonner";
import type { Moved } from "../../db/editHistory.ts";
import type { Edit } from "../../db/databaseContext.ts";
import {
  hasPatch,
  type Currency,
  type TransactionPatch,
  type TransactionRow,
} from "../../db/queries/transactions.ts";
import { useCurrencyLocales } from "../../lib/currencyLocales.ts";
import type { HistoryDirection } from "../../lib/historyKey.ts";
import type { TableActions } from "./ActionBar.tsx";
import { columns, features, type CellEditor, type TotalContext } from "./columns.ts";
import type { DisplayAmount } from "./displayAmount.ts";
import { selectBetween, selectionAnchor, textOffsetAtPoint, wordAt } from "./caret.ts";
import { cellsOf, copyText, splitPrefix, tabSeparated } from "./clipboard.ts";
import { historyAvailable, type EditHandle } from "./editHandle.ts";
import EditableCell, {
  type EditStart,
  type FinishHow,
  type SubmitResult,
} from "./EditableCell.tsx";
import {
  adding,
  areas,
  cellAtPoint,
  clampSelection,
  collapsed,
  columnCells,
  contains,
  covering,
  covers,
  coversAll,
  extend,
  extendTo,
  isRange,
  move,
  outline,
  ranging,
  rowsCovered,
  samePosition,
  sameSelection,
  subtracting,
  tab,
  type Bounds,
  type CellPosition,
  type Direction,
  type GridSelection,
  type Motion,
  type Outline,
} from "./grid.ts";
import type { GridMenuProps, HeaderMenuHandle, HeaderProps } from "./HeaderMenu.tsx";
import { isMarked, type MarkKind } from "./marks.ts";
import { partFor } from "./prefix.ts";
import {
  EMPTY_SEARCH,
  cellPattern,
  matchesIn,
  matchFinder,
  matchNumber,
  nextMatch,
  searchPattern,
  type SearchDirection,
  type SearchQuery,
} from "./search.ts";
import {
  CornerCell,
  HeaderCell,
  HeaderRow,
  RowNumberCell,
  TableFrame,
  TableHeader,
  TableRow,
} from "./TableParts.tsx";
import { gridTemplate, HEADER_HEIGHT, ROW_HEIGHT } from "./tableLayout.ts";
import { TOOLTIP_FADE, useTooltips } from "./tooltips.ts";
import { useMouseDrag, type Point } from "./useMouseDrag.ts";
import { sortedBy, type MenuColumn, type Sort } from "./view.ts";

const ARROWS: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/**
 * Where a key moves the selection, if it's a movement key. Ctrl (or Cmd)
 * with an arrow jumps to the grid's edge; with Home or End, to its first
 * or last cell. `pageRows` is how far Page Up and Page Down go.
 */
function motionFor(event: KeyboardEvent, pageRows: number): Motion | null {
  const jump = event.ctrlKey || event.metaKey;
  const direction = ARROWS[event.key];
  if (direction) return { kind: jump ? "edge" : "step", direction };
  if (event.key === "Home") return { kind: jump ? "gridStart" : "rowStart" };
  if (event.key === "End") return { kind: jump ? "gridEnd" : "rowEnd" };
  if (event.key === "PageUp") return { kind: "rows", count: -pageRows };
  if (event.key === "PageDown") return { kind: "rows", count: pageRows };
  return null;
}

type Editing = {
  cell: HeldCell;
  /**
   * The cell's row as it was when the edit started: what the edit shows,
   * and what it changes. Should the row change meanwhile (elsewhere), only
   * what the edit changes from this is stored.
   */
  row: TransactionRow;
  /** Replaces the cell's text, when the edit was started by typing it. */
  text?: string;
  /** Replaces the cell's editable prefix, when the edit was started by typing it. */
  prefix?: string;
  start: EditStart;
};

/** An edit starting with the caret at `offset` in `part`. */
const caretIn = (part: EditStart["part"], offset: number): EditStart => ({
  part,
  selection: [offset, offset],
});

/** A press on a cell, or a row's number, followed until the mouse button is released. */
type Drag = {
  /** The cell the range starts from; the pointer back over it selects just it. */
  origin: CellPosition;
  /**
   * Whether it selects whole rows, from a press on a row's number: from the
   * origin's (in the first column) to the one the pointer is over.
   */
  rows: boolean;
  /**
   * Where text selection started in the origin cell's input, to select from
   * while the pointer is over that cell. Null when the press doesn't select
   * text (it wasn't an edit, or it selected a word or everything).
   */
  textAnchor: number | null;
  /** Whether the pointer is over another cell (or row, selecting rows), selecting a range. */
  ranging: boolean;
  /**
   * What was selected when the press, with Ctrl (or Cmd), was on a selected
   * cell or row: the drag removes the cells from the origin on from it,
   * rather than selecting them. Null for any other press.
   */
  removingFrom: GridSelection | null;
};

/** A field to set on the transaction with `id`, as the columns it sets. */
export type TransactionChange = {
  id: string;
  field: CellEditor["field"];
  patch: TransactionPatch;
};

const editorOf = (column: number): CellEditor | undefined => columns[column]!.meta!.editor;

const columnOf = (field: CellEditor["field"]) =>
  columns.findIndex((column) => column.meta!.editor?.field === field);

/**
 * Where the action bar asks for a row to be added: above or below the
 * transaction with `id`, the active cell's, or with no cell active, null.
 * `column` is the active cell's, or with none, the counterparty's: the new
 * row's cell there is selected once it's added (see `lastAdded`).
 */
export type AddAt = { id: string | null; side: "above" | "below"; column: number };

/** A row added where `AddAt` asked: its transaction's id, and the column to select. */
export type Added = { id: string; column: number };

/**
 * A cell held by its row's transaction, to find again once the rows have
 * changed: `row` is where it was last found, so where to look first.
 */
type HeldCell = { id: string; column: number; row: number };

/**
 * A selection held as its cells (see `HeldCell`), so it follows their rows:
 * the corners of each of its ranges, the earlier ones too (see grid.ts).
 */
type HeldSelection = {
  active: HeldCell;
  head: HeldCell;
  earlier: readonly { from: HeldCell; to: HeldCell }[];
};

/** Whether two held cells are the same, found at the same row. */
const sameHeld = (a: HeldCell, b: HeldCell) =>
  a.id === b.id && a.column === b.column && a.row === b.row;

/** Whether two held selections hold the same cells, found at the same rows. */
const sameHeldSelection = (a: HeldSelection, b: HeldSelection) =>
  sameHeld(a.active, b.active) &&
  sameHeld(a.head, b.head) &&
  a.earlier.length === b.earlier.length &&
  a.earlier.every(
    (range, index) =>
      sameHeld(range.from, b.earlier[index]!.from) && sameHeld(range.to, b.earlier[index]!.to),
  );

/**
 * A header cell: a column's, by the column's index, or the corner's, over
 * the row numbers.
 */
type HeaderCell = number | "corner";

/**
 * Rows being marked from the action bar (see `actionBar`), while the row
 * they're marked against is picked: the active cell's, once there is one.
 * At first there's none, so only the rows being marked stand out.
 */
type Picking = {
  kind: MarkKind;
  /** By id, as sorting and filtering can move them while picking. */
  marked: string[];
  /** The selection picking started from, which cancelling goes back to. */
  from: HeldSelection;
  /**
   * The latest undo or redo when it started. Another ends it, as it can take
   * away rows being marked.
   */
  since: Moved<Edit> | null;
};

/**
 * The toast explaining picking, for each kind (see `Picking`): shown while
 * picking. Closing it cancels.
 */
const PICKING_HELP: Record<MarkKind, { title: string; description: string }> = {
  duplicate: {
    title: "Marking as duplicate",
    description: "Select the transaction that this is a duplicate of.",
  },
  transfer: {
    title: "Marking as transfer",
    description: "Pick the transaction from the other side of the transfer.",
  },
};

type TransactionsTableProps = {
  /** In the order they're shown. */
  rows: TransactionRow[];
  /** Each of `rows`' number, in the same order: rising, but not always by one. */
  rowNumbers: readonly number[];
  /** The most rows there can be: the numbers' column fits theirs, however many are shown. */
  maxRowNumber: number;
  categories: readonly string[];
  accounts: readonly string[];
  currencies: readonly Currency[];
  /**
   * A row's amount in the currency its account displays in, for its remarks
   * cell to say after its remarks (see `remarksNote`). Without, none does.
   */
  displayAmountOf?: (row: TransactionRow) => DisplayAmount | null;
  /**
   * What rows' amounts come to, `active` being the active cell's row, for
   * the total under the amounts selected (see the columns' `total`).
   * Without, there's no total.
   */
  amountTotalOf?: TotalContext["amountTotalOf"];
  /** Changes to store; several at once when a range is cleared. */
  onCommit: (changes: TransactionChange[]) => void;
  /**
   * The latest undo or redo, once `rows` show it. Each new one selects the
   * cells it changed, so it's clear what did (once the table is shown, if
   * it's hidden).
   */
  lastUndoOrRedo: Moved<Edit> | null;
  /**
   * Undo or redo asked for from a cell being edited (see EditableCell), or
   * the action bar.
   */
  onUndoOrRedo: (direction: HistoryDirection) => void;
  /**
   * The latest row added (see `actionBar`). Each new one's cell in its
   * column is selected, once it's in `rows`.
   */
  lastAdded?: Added | null;
  /**
   * The headers' menus, for sorting and filtering by their columns (see the
   * columns' `headerMenu`), and the corner's, for the table as a whole:
   * `sort` is how the rows are sorted, `render` renders a column header's
   * menu, and `corner` the corner's. Without, the headers are plain labels,
   * and the corner is empty.
   */
  menus?: {
    sort: Sort;
    render: (column: MenuColumn, header: HeaderProps) => ReactNode;
    corner: (header: GridMenuProps) => ReactNode;
  };
  /**
   * The action bar floating over the table (see ActionBar): `canUndo` and
   * `canRedo` are whether there's a change to undo and one to redo, `add`
   * adds a row (null while one can't be), `deleteRows` deletes rows (by
   * id), `mark` is what marking the rows `marked` (by id) as `kind`
   * against the row `picked` does, null while it would change nothing,
   * `unmark` unmarks rows (by id) as `kind`, `exists` is whether the
   * transaction with an id is still there (not deleted since, as elsewhere),
   * and `render` renders the bar, given what its buttons do to the table.
   * Without, there's none.
   */
  actionBar?: {
    canUndo: boolean;
    canRedo: boolean;
    add: ((at: AddAt) => void) | null;
    deleteRows: (ids: string[]) => void;
    mark: (kind: MarkKind, marked: readonly string[], picked: string) => (() => void) | null;
    unmark: (kind: MarkKind, ids: string[]) => void;
    exists: (id: string) => boolean;
    render: (actions: TableActions) => ReactNode;
  };
};

/**
 * Every transaction on one long page, as a spreadsheet: one cell is active,
 * a range of cells can be selected from it, and a cell turns into an input
 * as soon as it's pressed. Only the rows in (and near) the viewport are
 * rendered; the page scrolls as if all of them were there.
 */
/** For a table that isn't told the rows' amounts in their accounts' currencies. */
const noDisplayAmount = () => null;
/** For a table that isn't told what amounts come to. */
const noAmountTotal = () => null;

function TransactionsTable({
  rows,
  rowNumbers,
  maxRowNumber,
  categories,
  accounts,
  currencies,
  displayAmountOf = noDisplayAmount,
  amountTotalOf = noAmountTotal,
  onCommit,
  lastUndoOrRedo,
  onUndoOrRedo,
  lastAdded = null,
  menus,
  actionBar,
}: TransactionsTableProps) {
  // The table and virtualizer are mutable objects that return new results
  // from the same instance, so the React Compiler would memoize reads of
  // them and render stale rows. They are only read here, so opting this
  // component out keeps the rest of the app compiled.
  "use no memo";

  // The locales amounts are written in, as the cells show them and their
  // text is searched and copied (see `CurrencyLocales`).
  const locales = useCurrencyLocales();
  const context = { categories, accounts, currencies, locales };

  // Only its columns and headers are read: the rows are drawn straight from
  // `rows`, as building its row model for every transaction took about as
  // long as sorting them, on each change of the rows (an edit too).
  const table = useTable({ features, columns, data: rows });
  const leafColumns = table.getAllLeafColumns();
  const size = { rows: rows.length, columns: columns.length };
  // The rows' numbers, by id, for the notes about others (see the columns'
  // `note`): counted once one's asked for, and again only for other rows.
  const rowNumberOf = useMemo(() => {
    let numbers: Map<string, number> | undefined;
    return (id: string) =>
      (numbers ??= new Map(rows.map((row, index) => [row.id, rowNumbers[index]!]))).get(id);
  }, [rows, rowNumbers]);
  const noteContext = { rowNumberOf, displayAmountOf, locales };
  // Where each row is, by id: worked out once one's looked for away from
  // where it was last found, and again only for other rows.
  const indexOf = useMemo(() => {
    let indexes: Map<string, number> | undefined;
    return (id: string) => (indexes ??= new Map(rows.map((row, index) => [row.id, index]))).get(id);
  }, [rows]);

  /** `cell`, held by its row's transaction. */
  const hold = ({ row, column }: CellPosition): HeldCell => ({ id: rows[row]!.id, column, row });

  /** Where `cell` is now, if its row is still shown. */
  function whereHeld({ id, column, row }: HeldCell): CellPosition | null {
    if (rows[row]?.id === id) return { row, column };
    const index = indexOf(id);
    return index === undefined ? null : { row: index, column };
  }

  // Held by its cells' rows, so it follows them as the rows change. A cell
  // whose row is gone falls on the row that took its place (or the last
  // there is), which it then follows.
  const [held, setHeld] = useState<HeldSelection | null>(null);

  /** `selection`, held by its cells' rows' transactions. */
  const holdSelection = (selection: GridSelection): HeldSelection => ({
    active: hold(selection.active),
    head: hold(selection.head),
    earlier: selection.earlier.map(({ from, to }) => ({ from: hold(from), to: hold(to) })),
  });

  /** Where `held` is now, as positions in `rows`. */
  function whereSelected(held: HeldSelection | null): GridSelection | null {
    if (held === null) return null;
    const where = (cell: HeldCell): CellPosition => whereHeld(cell) ?? cell;
    return clampSelection(
      {
        active: where(held.active),
        head: where(held.head),
        earlier: held.earlier.map(({ from, to }) => ({ from: where(from), to: where(to) })),
      },
      size,
    );
  }
  const selection = whereSelected(held);

  /**
   * Selects `next`, as positions in `rows`, or what it returns for the
   * selection there is; returning that same one changes nothing.
   */
  function setSelection(
    next: GridSelection | null | ((current: GridSelection | null) => GridSelection | null),
  ) {
    setHeld((current) => {
      const resolved = whereSelected(current);
      const value = typeof next === "function" ? next(resolved) : next;
      if (value === resolved) return current;
      return value && holdSelection(value);
    });
  }

  // What the selected cells come to, said under the last of them (see
  // `selectionTotal`). Found once for the cells selected, though the table
  // renders again as the page scrolls: a whole column can be selected.
  const [findTotalOnce] = useState(totalFinder);
  const total = selection && findTotalOnce(selection, rows, { amountTotalOf, locales });

  // The edit closes, unsaved, if its row goes (deleted elsewhere).
  const [editing, setEditing] = useState<Editing | null>(null);
  const editingAt = editing && whereHeld(editing.cell);

  // What's held follows where it was found, once the rows have changed: a
  // row that's gone lets go of its cell, the selection holding the row that
  // took its place, and the edit closing. Adjusted while rendering, as soon
  // as it differs, so nothing is drawn from what was held before.
  if (held !== null) {
    const next = selection && holdSelection(selection);
    if (next === null || !sameHeldSelection(next, held)) setHeld(next);
  }
  if (editing !== null && editingAt?.row !== editing.cell.row)
    setEditing(
      editingAt === null ? null : { ...editing, cell: { ...editing.cell, row: editingAt.row } },
    );
  // Whether the edit has changed its cell: the action bar's undo and redo
  // depend on it (see EditHandle).
  const [editModified, setEditModified] = useState(false);
  // The header that's active, while no cell is: from the keyboard, Up from
  // the first row reaches the headers, where their menus open.
  const [headerCell, setHeaderCell] = useState<HeaderCell | null>(null);
  const activeHeader = selection === null ? headerCell : null;
  // What the action bar's search looks for, and the pattern it searches
  // with (see search.ts): what it finds in the cells is highlighted, and
  // the bar goes from one cell it's found in to the next.
  const [search, setSearch] = useState<{
    query: SearchQuery;
    searched: ReturnType<typeof searchPattern>;
  }>({ query: EMPTY_SEARCH, searched: null });
  const pattern = search.searched?.ok ? search.searched.value : null;
  // Found once for the rows and pattern, though both rendering and changing
  // the search ask.
  const [findMatchesOnce] = useState(matchFinder);
  const found = pattern && findMatchesOnce(rows, pattern, locales);
  const [started, setPicking] = useState<Picking | null>(null);
  // Rows deleted elsewhere drop out of what's being marked, here and from
  // now on; with none left, picking ends, as cancelling would. (Rows the
  // view hides are still marked.)
  const stillMarked = started?.marked.filter((id) => actionBar?.exists(id) ?? true) ?? [];
  if (started !== null && stillMarked.length < started.marked.length)
    setPicking(stillMarked.length === 0 ? null : { ...started, marked: stillMarked });
  const picking =
    started === null || started.since !== lastUndoOrRedo || stillMarked.length === 0
      ? null
      : stillMarked.length === started.marked.length
        ? started
        : { ...started, marked: stillMarked };
  // While picking, the active cell's row is the one picked, and this marks
  // against it, unless that would change nothing.
  const pickedRow = picking && selection ? selection.active.row : null;
  const markPicked =
    picking && pickedRow !== null && actionBar
      ? actionBar.mark(picking.kind, picking.marked, rows[pickedRow]!.id)
      : null;
  // Picking explains itself in a toast until it ends, however it does.
  // Closing the toast cancels, as the action bar's cancel does.
  const cancelFromToast = useEffectEvent(() => {
    if (picking) cancelPicking(picking);
  });
  // By its kind: rows dropping out of it don't explain it again.
  const pickingKind = picking?.kind ?? null;
  useEffect(() => {
    if (pickingKind === null) return;
    const { title, description } = PICKING_HELP[pickingKind];
    // Sonner says it was dismissed when it's taken away here too.
    let takenAway = false;
    const id = toast(title, {
      description,
      duration: Infinity,
      closeButton: true,
      onDismiss: () => {
        if (!takenAway) cancelFromToast();
      },
    });
    return () => {
      takenAway = true;
      toast.dismiss(id);
    };
  }, [pickingKind]);
  const gridId = useId();
  const cellId = (cell: CellPosition) => `${gridId}-${cell.row}-${cell.column}`;
  const headerId = (header: HeaderCell) => `${gridId}-header-${header}`;
  // The header cells are always rendered, and line up with their columns'.
  const headerOf = (header: HeaderCell) => document.getElementById(headerId(header))!;
  const template = gridTemplate(String(maxRowNumber).length);

  const gridRef = useRef<HTMLDivElement>(null);
  const headerRowRef = useRef<HTMLDivElement>(null);
  // The input of the cell being edited.
  const inputRef = useRef<HTMLInputElement>(null);
  // What can be done to the edit from outside its cell.
  const editHandleRef = useRef<EditHandle>(null);
  // The headers' menus, while they have them (see `menus`).
  const menusRef = useRef(new Map<HeaderCell, HeaderMenuHandle | null>());
  const dragRef = useRef<Drag | null>(null);

  // The virtualizer measures scroll positions from the top of the page; it
  // needs to know where the rows start.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    setScrollMargin(bodyRef.current!.getBoundingClientRect().top + window.scrollY);
  }, []);

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    // By transaction, so a row stays the same element (an edit in it too)
    // when rows come or go before it.
    getItemKey: (index) => rows[index]!.id,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    scrollMargin,
    // Scrolling a row into view stops below the sticky header.
    scrollPaddingStart: HEADER_HEIGHT,
    // Keep the active cell's row rendered when it scrolls out of view, so
    // the grid can still point at the cell, and the input of an edit in it
    // (always the active cell) isn't thrown away. In order, so its row is
    // never moved in the DOM: that would blur the input, and React's
    // focusing it again makes Firefox scroll back to it.
    rangeExtractor: (range: Range) => {
      const indexes = defaultRangeExtractor(range);
      if (selection && !indexes.includes(selection.active.row)) indexes.push(selection.active.row);
      return indexes.sort((a, b) => a - b);
    },
  });

  function focusGrid() {
    gridRef.current!.focus({ preventScroll: true });
  }

  /** How many rows Page Up and Page Down move: as many as fit below the header. */
  function pageRows() {
    return Math.max(
      1,
      Math.floor((document.documentElement.clientHeight - HEADER_HEIGHT) / ROW_HEIGHT),
    );
  }

  /**
   * Scrolls the page so `cell` is in view, rendered or not. With `rows`, it
   * first scrolls that many rows, as Page Up and Page Down do, so the cell
   * stays where it was on screen.
   */
  function reveal(cell: CellPosition, rows = 0) {
    const offset = (virtualizer.scrollOffset ?? window.scrollY) + rows * ROW_HEIGHT;
    const top = scrollMargin + cell.row * ROW_HEIGHT;
    const visible =
      top >= offset + HEADER_HEIGHT &&
      top + ROW_HEIGHT <= offset + document.documentElement.clientHeight;
    if (rows !== 0 && visible) virtualizer.scrollToOffset(offset);
    else virtualizer.scrollToIndex(cell.row, { align: "auto" });
    revealColumn(cell.column);
  }

  /**
   * Scrolls the page sideways, if it has to, so `column` is in view: the
   * corner's, the row numbers'.
   */
  function revealColumn(column: HeaderCell) {
    const box = headerOf(column).getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    // In whole pixels, rounded so all of the column comes into view: WebKit
    // drops the fraction of a scroll, and columns can start partway into a pixel.
    if (box.left < 0) window.scrollBy(Math.floor(box.left), 0);
    else if (box.right > width) window.scrollBy(Math.ceil(box.right - width), 0);
  }

  /** Moves on from `column`'s header to its first cell, if there are rows. */
  function leaveHeader(column: number) {
    focusGrid();
    if (size.rows === 0) return;
    const cell = { row: 0, column };
    select(collapsed(cell), cell);
  }

  /** Makes `header` active, in place of any cell. */
  function activateHeader(header: HeaderCell) {
    setSelection(null);
    setHeaderCell(header);
    revealColumn(header);
  }

  function select(next: GridSelection, show: CellPosition, scrollRows = 0) {
    setSelection(next);
    reveal(show, scrollRows);
  }

  /** Starts editing `cell` as `start` says (see Editing). */
  function startEditing(cell: CellPosition, start: Omit<Editing, "cell" | "row">) {
    setSelection(collapsed(cell));
    setEditing({ cell: hold(cell), row: rows[cell.row]!, ...start });
  }

  /**
   * What Enter does from `cell` once it's been edited, or if it can't be:
   * makes the cell below (or above) active, without editing it. At the
   * grid's edge, `cell` stays active.
   */
  function enter(cell: CellPosition, up: boolean) {
    const next = move(collapsed(cell), { kind: "step", direction: up ? "up" : "down" }, size);
    select(next, next.active);
  }

  function finishEditing(cell: CellPosition, how: FinishHow) {
    // Only if still editing this cell: pressing another cell finishes this
    // one after the other has started.
    const { id } = rows[cell.row]!;
    setEditing((current) =>
      current && current.cell.id === id && current.cell.column === cell.column ? null : current,
    );
    if (how === "away") return;
    if (how === "down" || how === "up") enter(cell, how === "up");
    else {
      const next =
        how === "stay" ? collapsed(cell) : tab(collapsed(cell), how === "previous", size);
      select(next, next.active);
    }
    focusGrid();
  }

  /**
   * Stores what an edit of `row`'s cell changed: `started` is the row as it
   * was when the edit started (see Editing), which is what the text is read
   * against, and what it's changed from.
   */
  function submit(
    started: TransactionRow,
    row: TransactionRow,
    editor: CellEditor,
    text: string,
    create: boolean,
    prefix: string | undefined,
  ): SubmitResult {
    // Unchanged text is never parsed, so a stored value the parser wouldn't
    // accept can still be left as it is. Nor is it stored: the cell may have
    // changed elsewhere since.
    if (
      text === editor.editText(started, locales) &&
      (prefix === undefined || prefix === editor.prefix?.editText(started))
    )
      return { ok: true };
    const result = editor.parse(text, started, { ...context, create, prefix });
    if (!result.ok) return result;
    // Typed differently but the same value, like `1234.5` for `1234.50`.
    if (hasPatch(row, result.value)) return { ok: true };
    onCommit([{ id: row.id, field: editor.field, patch: result.value }]);
    return { ok: true };
  }

  /** What `row`'s emptied cell stores, or why it can't be empty. */
  function clearedValue(editor: CellEditor, row: TransactionRow) {
    return editor.parse("", row, { ...context, create: false });
  }

  /**
   * Empties the cells in `areas` that can be empty, leaving the rest, as one
   * change: a cell in several of them, where ranges overlap, is emptied once.
   */
  function clearCells(areas: readonly Bounds[]) {
    const changes: TransactionChange[] = [];
    // The cells looked at, each by its place counting along the rows.
    const seen = new Set<number>();
    for (const area of areas)
      for (let column = area.left; column <= area.right; column++) {
        const editor = editorOf(column);
        if (!editor) continue;
        for (let index = area.top; index <= area.bottom; index++) {
          const place = index * size.columns + column;
          if (seen.has(place)) continue;
          seen.add(place);
          const row = rows[index]!;
          const cleared = clearedValue(editor, row);
          if (cleared.ok && !hasPatch(row, cleared.value))
            changes.push({ id: row.id, field: editor.field, patch: cleared.value });
        }
      }
    if (changes.length > 0) onCommit(changes);
  }

  // Which undo or redo has been shown; the effect runs again when the page
  // is shown again, and mustn't select it again then. Selected before the
  // browser draws the rows it changed, so they're never drawn without it.
  const shownUndoOrRedoRef = useRef<typeof lastUndoOrRedo>(null);
  useLayoutEffect(() => {
    if (lastUndoOrRedo === null || lastUndoOrRedo === shownUndoOrRedoRef.current) return;
    shownUndoOrRedoRef.current = lastUndoOrRedo;
    const { about } = lastUndoOrRedo.step;
    if (about.kind !== "transaction") return;
    const indexOf = new Map(rows.map((row, index) => [row.id, index]));
    const next = covering(
      about.cells.flatMap(({ id, field }) => {
        const row = indexOf.get(id);
        return row === undefined ? [] : [{ row, column: columnOf(field) }];
      }),
    );
    if (next) select(next, next.active);
  });

  // Which added row has been selected, as for undo and redo above, and as
  // soon. Until it's in the rows, there's nothing to select yet.
  const shownAddedRef = useRef<Added | null>(null);
  useLayoutEffect(() => {
    if (lastAdded === null || lastAdded === shownAddedRef.current) return;
    const row = rows.findIndex(({ id }) => id === lastAdded.id);
    if (row === -1) return;
    shownAddedRef.current = lastAdded;
    const cell = { row, column: lastAdded.column };
    select(collapsed(cell), cell);
  });

  /** The action bar's undo or redo: the edit's, while there is one (see EditHandle). */
  function undoOrRedo(direction: HistoryDirection) {
    if (editHandleRef.current) editHandleRef.current.undoOrRedo(direction);
    else onUndoOrRedo(direction);
  }

  /**
   * The action bar's add, beside the active cell's row: an edit is settled
   * first (see EditHandle), so it's saved, or dropped if it can't be.
   */
  function addRow(add: (at: AddAt) => void, side: AddAt["side"]) {
    editHandleRef.current?.settle();
    add({
      id: selection ? rows[selection.active.row]!.id : null,
      side,
      column: selection?.active.column ?? columnOf("counterparty"),
    });
  }

  /** The transactions of the rows `selection`'s ranges cover, top to bottom. */
  function idsCovered(selection: GridSelection) {
    return rowsCovered(selection).map((row) => rows[row]!.id);
  }

  /**
   * The action bar's delete, of every row `selection`'s ranges cover: an
   * edit is settled first (see EditHandle). The active cell's column stays
   * active, on the row that takes the topmost one's place, or the last
   * there is.
   */
  function deleteSelectedRows(deleteRows: (ids: string[]) => void, selection: GridSelection) {
    editHandleRef.current?.settle();
    deleteRows(idsCovered(selection));
    setSelection(collapsed({ row: rowsCovered(selection)[0]!, column: selection.active.column }));
  }

  /**
   * The action bar's unmark as a duplicate or a transfer, of every row
   * `selection` covers: an edit is settled first (see EditHandle). The
   * selection stays as it is.
   */
  function unmarkSelectedRows(
    unmark: (kind: MarkKind, ids: string[]) => void,
    kind: MarkKind,
    selection: GridSelection,
  ) {
    editHandleRef.current?.settle();
    unmark(kind, idsCovered(selection));
  }

  /**
   * The action bar's mark as a duplicate or a transfer, of every row
   * `selection` covers: an edit is settled first (see EditHandle), then the
   * row to mark them against is picked, with none picked at first.
   */
  function startPicking(kind: MarkKind, selection: GridSelection) {
    editHandleRef.current?.settle();
    setPicking({
      kind,
      marked: idsCovered(selection),
      from: holdSelection(selection),
      since: lastUndoOrRedo,
    });
    setSelection(null);
    // Nor is a header active, though one may have been last.
    setHeaderCell(null);
    focusGrid();
  }

  /** Marks the rows against the one picked, which stays selected. */
  function confirmPicking(mark: () => void) {
    mark();
    setPicking(null);
  }

  /**
   * Stops picking without marking: the selection goes back to where picking
   * started, if its rows are still shown, or else stays as it is.
   */
  function cancelPicking({ from }: Picking) {
    setPicking(null);
    const cells = [
      from.active,
      from.head,
      ...from.earlier.flatMap((range) => [range.from, range.to]),
    ];
    if (!cells.every((cell) => whereHeld(cell) !== null)) return;
    const selected = whereSelected(from)!;
    select(selected, selected.active);
  }

  /**
   * The action bar's search, looking for `query` now: the first cell it's
   * found in from the active cell on (or from the first cell) is selected,
   * the active cell itself if it's found there. Going on typing, the cell
   * stays selected while it's still found there.
   */
  function changeSearch(query: SearchQuery) {
    const searched = searchPattern(query);
    setSearch({ query, searched });
    if (!searched?.ok) return;
    const cell = nextMatch(
      findMatchesOnce(rows, searched.value, locales),
      selection?.active ?? null,
      "next",
      true,
    );
    if (cell) select(collapsed(cell), cell);
  }

  /**
   * The action bar's previous or next match: selects the cell found before
   * or after the active one (see `nextMatch`). An edit is settled first (see
   * EditHandle). While picking, its row is the one picked.
   */
  function goToMatch(found: readonly number[], direction: SearchDirection) {
    editHandleRef.current?.settle();
    const cell = nextMatch(found, selection?.active ?? null, direction);
    if (cell) select(collapsed(cell), cell);
  }

  /** What the action bar's buttons do here (see `actionBar`). */
  function barActions({
    add,
    deleteRows,
    unmark,
    ...history
  }: NonNullable<typeof actionBar>): TableActions {
    const { canUndo, canRedo } = historyAvailable(editModified, history);
    // While picking, rows can't be added or deleted, nor others marked.
    const usable = picking === null ? selection : null;
    // The rows its ranges cover, however many ranges.
    const covered = usable ? rowsCovered(usable) : [];
    const oneRow = covered.length === 1 ? usable : null;
    // Rows all marked as one already are unmarked, rather than marked again.
    const unmarking = (kind: MarkKind) =>
      usable !== null && covered.every((row) => isMarked(rows[row]!, kind))
        ? () => unmarkSelectedRows(unmark, kind, usable)
        : null;
    return {
      undo: canUndo ? () => undoOrRedo("undo") : null,
      redo: canRedo ? () => undoOrRedo("redo") : null,
      addAbove: picking === null && add ? () => addRow(add, "above") : null,
      addBelow: picking === null && add ? () => addRow(add, "below") : null,
      deleteRows: usable && (() => deleteSelectedRows(deleteRows, usable)),
      markDuplicate: usable && (() => startPicking("duplicate", usable)),
      // A transfer is between two transactions: this one, and the one picked.
      markTransfer: oneRow && (() => startPicking("transfer", oneRow)),
      unmarkDuplicate: unmarking("duplicate"),
      // Each side of a transfer is unmarked on its own, so any number of them.
      unmarkTransfer: unmarking("transfer"),
      picking: picking && {
        kind: picking.kind,
        picked:
          pickedRow !== null
            ? { row: pickedRow + 1, mark: markPicked && (() => confirmPicking(markPicked)) }
            : null,
        cancel: () => cancelPicking(picking),
      },
      search: {
        query: search.query,
        invalid: search.searched?.ok === false,
        count: found && {
          number: selection && matchNumber(found, selection.active),
          total: found.length,
        },
        change: changeSearch,
        previous: found?.length ? () => goToMatch(found, "previous") : null,
        next: found?.length ? () => goToMatch(found, "next") : null,
      },
    };
  }

  /**
   * Copies the selected cells (see clipboard.ts), and with `cut`, empties
   * them as Delete does. Only while the grid itself has focus: a cell's
   * input, or a header's menu, copies as it does. Not while picking a row,
   * or with a header active. Several separate ranges can't be copied, as in
   * a spreadsheet: there's no one block of cells to paste.
   */
  function handleCopy(event: globalThis.ClipboardEvent, cut: boolean) {
    if (document.activeElement !== gridRef.current || !event.clipboardData) return;
    if (picking !== null || activeHeader !== null || selection === null) return;
    event.preventDefault();
    const ranges = areas(selection);
    if (ranges.length > 1) {
      toast.error(`Can't ${cut ? "cut" : "copy"} several ranges at once`, { id: "clipboard" });
      return;
    }
    const { top, bottom, left, right } = ranges[0]!;
    const cells: string[][] = [];
    for (let index = top; index <= bottom; index++) {
      const row = rows[index]!;
      const texts: string[] = [];
      for (let column = left; column <= right; column++)
        texts.push(copyText(columns[column]!.meta!, row, locales));
      cells.push(texts);
    }
    event.clipboardData.setData("text/plain", tabSeparated(cells));
    if (cut) clearCells(ranges);
  }

  /**
   * Pastes into the selected cells, as one change (see clipboard.ts). One
   * value fills every selected cell. A block of them goes from the top left
   * of the selection on, as far as the grid goes, and is selected; it can't
   * go into several separate ranges. Each value is stored as typing it would
   * be, but all or none: if one can't be, none is, and a toast says which
   * and why. A value as the cell copies is left as it is. As for copying,
   * only while the grid itself has focus, not picking or on a header.
   */
  function handlePaste(event: globalThis.ClipboardEvent) {
    if (document.activeElement !== gridRef.current || !event.clipboardData) return;
    if (picking !== null || activeHeader !== null || selection === null) return;
    event.preventDefault();
    const cells = cellsOf(event.clipboardData.getData("text/plain"));
    const ranges = areas(selection);
    // Each cell to paste into, with what's pasted into it.
    const targets: { cell: CellPosition; text: string }[] = [];
    let pasted: GridSelection | null = null;
    let linesLeftOut = 0;
    let columnsLeftOut = 0;
    if (cells.length === 1 && cells[0]!.length === 1) {
      const text = cells[0]![0]!;
      // Each once, where ranges overlap, counting along the rows.
      const seen = new Set<number>();
      for (const area of ranges)
        for (let row = area.top; row <= area.bottom; row++)
          for (let column = area.left; column <= area.right; column++) {
            const place = row * size.columns + column;
            if (seen.has(place)) continue;
            seen.add(place);
            targets.push({ cell: { row, column }, text });
          }
    } else {
      if (ranges.length > 1) {
        toast.error("Can't paste several cells into several ranges", { id: "clipboard" });
        return;
      }
      const { top, left } = ranges[0]!;
      // Not Math.max(...): a long paste is more lines than it takes arguments.
      const width = cells.reduce((widest, line) => Math.max(widest, line.length), 0);
      linesLeftOut = Math.max(0, top + cells.length - size.rows);
      columnsLeftOut = Math.max(0, left + width - size.columns);
      cells
        .slice(0, cells.length - linesLeftOut)
        .forEach((line, down) =>
          line
            .slice(0, width - columnsLeftOut)
            .forEach((text, across) =>
              targets.push({ cell: { row: top + down, column: left + across }, text }),
            ),
        );
      pasted = ranging(
        { row: top, column: left },
        { row: top + cells.length - linesLeftOut - 1, column: left + width - columnsLeftOut - 1 },
      );
    }

    const changes: TransactionChange[] = [];
    for (const { cell, text } of targets) {
      const meta = columns[cell.column]!.meta!;
      const editor = meta.editor;
      const row = rows[cell.row]!;
      if (!editor || text === copyText(meta, row, locales)) continue;
      const { prefix, text: typed } = editor.prefix ? splitPrefix(text) : { text };
      const result = editor.parse(typed, row, { ...context, create: false, prefix });
      if (!result.ok) {
        const header = String(columns[cell.column]!.header);
        toast.error(`Nothing was pasted. Row ${rowNumbers[cell.row]}, ${header}: ${result.error}`, {
          id: "clipboard",
        });
        return;
      }
      if (!hasPatch(row, result.value))
        changes.push({ id: row.id, field: editor.field, patch: result.value });
    }
    if (changes.length > 0) onCommit(changes);
    if (pasted) select(pasted, pasted.active);
    const leftOut = [
      linesLeftOut > 0 &&
        `${linesLeftOut} ${linesLeftOut === 1 ? "line" : "lines"} past the last row`,
      columnsLeftOut > 0 &&
        `${columnsLeftOut} ${columnsLeftOut === 1 ? "column" : "columns"} past the last column`,
    ].filter(Boolean);
    if (leftOut.length > 0)
      toast(`Pasted what fits: ${leftOut.join(", and ")} left out`, { id: "clipboard" });
  }

  // With nothing selected to copy, and nothing editable focused, browsers
  // send a copy or a cut to the body (Firefox), or the focused element
  // (Chromium's copy, but not its cut): the document has them either way.
  // A paste too.
  const copied = useEffectEvent((event: globalThis.ClipboardEvent) =>
    handleCopy(event, event.type === "cut"),
  );
  const pastedIn = useEffectEvent(handlePaste);
  useEffect(() => {
    document.addEventListener("copy", copied);
    document.addEventListener("cut", copied);
    document.addEventListener("paste", pastedIn);
    return () => {
      document.removeEventListener("copy", copied);
      document.removeEventListener("cut", copied);
      document.removeEventListener("paste", pastedIn);
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent) {
    // Keys typed into a cell's input, or a header's menu, are theirs.
    if (event.target !== event.currentTarget) return;
    if (activeHeader !== null) handleHeaderKey(event, activeHeader);
    else if (picking !== null) handlePickingKey(event, picking);
    else if (selection !== null) handleCellKey(event, selection);
  }

  /**
   * Keys while picking a row (see `Picking`): movement keys move the active
   * cell, and with it the row picked, Shift making no range. Before a row is
   * picked, they move from the cell that was active when picking started, or
   * if its row isn't shown, pick the first row. Up from the first row goes
   * on to the headers, as usual. Enter marks against the row picked, and
   * Escape stops picking.
   */
  function handlePickingKey(event: KeyboardEvent, picking: Picking) {
    const motion = motionFor(event, pageRows());
    if (motion && size.rows > 0) {
      event.preventDefault();
      const from = selection?.active ?? whereHeld(picking.from.active);
      if (from === null) {
        const first = { row: 0, column: picking.from.active.column };
        select(collapsed(first), first);
        return;
      }
      if (motion.kind === "step" && motion.direction === "up" && from.row === 0) {
        activateHeader(from.column);
        return;
      }
      const next = move(collapsed(from), motion, size);
      select(next, next.active, motion.kind === "rows" ? motion.count : 0);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (markPicked) confirmPicking(markPicked);
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelPicking(picking);
    }
  }

  /**
   * Keys on an active header: Left and Right move along the headers, Home
   * and End to the first and last column's, Down goes back to the first row
   * (the first column's, from the corner), and Enter, Space or Alt+Down open
   * the header's menu, while the headers have them. The corner is only
   * reached while it has a menu: Left from the first column's.
   */
  function handleHeaderKey(event: KeyboardEvent, header: HeaderCell) {
    const last = columns.length - 1;
    const leftmost: HeaderCell = menus ? "corner" : 0;
    const along: Record<string, HeaderCell> = {
      ArrowLeft: header === "corner" || header === 0 ? leftmost : header - 1,
      ArrowRight: header === "corner" ? 0 : Math.min(header + 1, last),
      Home: 0,
      End: last,
    };
    if (Object.hasOwn(along, event.key)) {
      event.preventDefault();
      const next = along[event.key]!;
      setHeaderCell(next);
      revealColumn(next);
    } else if (
      event.key === "Enter" ||
      event.key === " " ||
      (event.key === "ArrowDown" && event.altKey)
    ) {
      const menu = menusRef.current.get(header);
      if (!menu) return;
      event.preventDefault();
      menu.open();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      leaveHeader(header === "corner" ? 0 : header);
    }
  }

  function handleCellKey(event: KeyboardEvent, selection: GridSelection) {
    const { active } = selection;
    const motion = motionFor(event, pageRows());
    const editor = editorOf(active.column);

    if (motion) {
      event.preventDefault();
      // Up from the first row goes on to the column's header.
      if (
        motion.kind === "step" &&
        motion.direction === "up" &&
        !event.shiftKey &&
        active.row === 0
      ) {
        activateHeader(active.column);
        return;
      }
      const next = event.shiftKey ? extend(selection, motion, size) : move(selection, motion, size);
      select(
        next,
        event.shiftKey ? next.head : next.active,
        motion.kind === "rows" ? motion.count : 0,
      );
    } else if (event.key === "Tab") {
      const next = tab(selection, event.shiftKey, size);
      // At the grid's first or last cell, Tab leaves the grid.
      if (samePosition(next.active, active)) return;
      event.preventDefault();
      select(next, next.active);
    } else if (event.key === "Escape" && isRange(selection)) {
      event.preventDefault();
      setSelection(collapsed(active));
    } else if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      // Every range's cells, in one change.
      if (isRange(selection)) clearCells(areas(selection));
      else if (!editor) return;
      // Delete clears a cell that can be empty. Otherwise it, and Backspace
      // always, start an edit of empty text.
      else if (event.key === "Delete" && clearedValue(editor, rows[active.row]!).ok)
        clearCells(areas(selection));
      else {
        reveal(active);
        startEditing(active, { text: "", start: caretIn("text", 0) });
      }
    } else if (editor && (event.key === "Enter" || event.key === "F2")) {
      // Edits the active cell, a range's too, from the end of what it has.
      // Enter ends the edit again, going on to the cell below (see CellInput).
      event.preventDefault();
      reveal(active);
      startEditing(active, {
        start: caretIn("text", editor.editText(rows[active.row]!, locales).length),
      });
    } else if (event.key === "Enter") {
      // A cell that can't be edited: Enter goes on as it does from an edit.
      event.preventDefault();
      enter(active, event.shiftKey);
    } else if (editor && isTypedCharacter(event)) {
      event.preventDefault();
      reveal(active);
      // What's typed replaces what's there: a letter, an editable prefix.
      if (editor.prefix && partFor(event.key) === "prefix")
        startEditing(active, { prefix: event.key, start: caretIn("prefix", event.key.length) });
      else startEditing(active, { text: event.key, start: caretIn("text", event.key.length) });
    }
  }

  const drag = useMouseDrag({
    move: ({ x, y }) => {
      const current = dragRef.current!;
      const pointed = cellAtPoint(layout(), size, x, y);
      // Selecting rows, the range runs to the last cell of the pointer's row.
      const cell = current.rows ? { row: pointed.row, column: size.columns - 1 } : pointed;
      current.ranging = current.rows
        ? pointed.row !== current.origin.row
        : !samePosition(cell, current.origin);
      // The range from the origin, with the earlier ones the press kept; or,
      // removing, what was selected without it.
      setSelection((selected) => {
        const range = { from: current.origin, to: cell };
        const next = current.removingFrom
          ? subtracting(current.removingFrom, range)
          : selected === null
            ? ranging(current.origin, cell)
            : { ...selected, active: current.origin, head: cell };
        return selected !== null && sameSelection(selected, next) ? selected : next;
      });
      const input = inputRef.current;
      if (!current.ranging && current.textAnchor !== null && input)
        selectBetween(input, current.textAnchor, textOffsetAtPoint(input, x, y));
    },
    end: () => {
      // A range was selected: an edit the press started or carried on ends
      // here, saved as if the user had clicked away.
      if (dragRef.current!.ranging) focusGrid();
      dragRef.current = null;
    },
    autoScroll: () => dragRef.current?.ranging ?? false,
    topInset: () => headerRowRef.current!.getBoundingClientRect().bottom,
  });

  /** Where the cells are on screen now. */
  function layout() {
    return {
      top: bodyRef.current!.getBoundingClientRect().top,
      rowHeight: ROW_HEIGHT,
      columnLefts: columns.map((_, column) => headerOf(column).getBoundingClientRect().left),
    };
  }

  /** A press on a header makes it active; on its button, the browser also opens its menu. */
  function handleHeaderPress(header: HeaderCell, event: MouseEvent) {
    if (event.button !== 0) return;
    // Focus stays on the grid, so the keyboard carries on from the header.
    event.preventDefault();
    // Moving focus here first ends any edit, submitting it.
    focusGrid();
    activateHeader(header);
  }

  /**
   * A press on a cell. With Shift, it extends the active cell's range to
   * it; with Ctrl (or Cmd), it starts a new range there, keeping those
   * selected, or, on a selected cell, removes it from them. Dragging on
   * selects (or removes) up to the cell the pointer is over. `at` is where
   * in the cell's edit text it was pressed (see EditableCell).
   */
  function handlePress(cell: CellPosition, event: MouseEvent, at: number | null) {
    const point: Point = { x: event.clientX, y: event.clientY };
    const input = inputRef.current;
    const isEditing = editingAt !== null && samePosition(editingAt, cell) && input !== null;

    if (picking) {
      // Picks its row: nothing is edited or ranged while picking.
      focusGrid();
      setSelection(collapsed(cell));
      return;
    }
    if (event.shiftKey && selection && !isEditing) {
      // Extends the range from the active cell, ending any edit.
      focusGrid();
      setSelection(extendTo(selection, cell));
      dragRef.current = {
        origin: selection.active,
        rows: false,
        textAnchor: null,
        ranging: !samePosition(cell, selection.active),
        removingFrom: null,
      };
    } else if (isEditing) {
      // Pressing inside the text's input (a prefix's input takes its own
      // presses): place the caret or select text, like the browser would.
      input.focus();
      const offset = textOffsetAtPoint(input, point.x, point.y);
      let textAnchor: number | null = null;
      if (event.detail === 2) input.setSelectionRange(...wordAt(input.value, offset));
      else if (event.detail >= 3) input.select();
      else {
        textAnchor = event.shiftKey ? selectionAnchor(input) : offset;
        selectBetween(input, textAnchor, offset);
      }
      dragRef.current = {
        origin: cell,
        rows: false,
        textAnchor,
        ranging: false,
        removingFrom: null,
      };
    } else if (addsRange(event) && selection) {
      // Never edits. Moving focus here first ends any edit, submitting it.
      focusGrid();
      // Removing the one cell selected leaves it selected (see `subtracting`).
      const removes = covers(selection, cell);
      setSelection(
        removes ? subtracting(selection, { from: cell, to: cell }) : adding(selection, cell),
      );
      dragRef.current = {
        origin: cell,
        rows: false,
        textAnchor: null,
        ranging: false,
        removingFrom: removes ? selection : null,
      };
    } else {
      // A press makes the cell active; a press on the active cell edits it
      // (so a double-click edits). The active cell of a range is only left
      // as the one cell selected.
      const edits =
        at !== null &&
        selection !== null &&
        !isRange(selection) &&
        samePosition(selection.active, cell);
      // Moving focus here first ends any other edit, submitting it.
      focusGrid();
      if (edits) startEditing(cell, { start: caretIn("text", at) });
      else setSelection(collapsed(cell));
      const textAnchor = edits ? at : null;
      dragRef.current = {
        origin: cell,
        rows: false,
        textAnchor,
        ranging: false,
        removingFrom: null,
      };
    }
    drag(point);
  }

  /**
   * A press on a row's number selects the row, its first cell active; with
   * Shift, the rows from the active cell's to it; with Ctrl (or Cmd), the
   * row as well as the ranges selected, or, if all its cells are selected,
   * removes it from them. Dragging on selects (or removes) the rows up to
   * the one the pointer is over. While picking, it picks the row.
   */
  function handleRowPress(row: number, event: MouseEvent) {
    if (event.button !== 0) return;
    // The grid selects, not the browser: it would select the numbers' text.
    event.preventDefault();
    // Moving focus here first ends any edit, submitting it.
    focusGrid();
    if (picking) {
      setSelection(collapsed({ row, column: 0 }));
      return;
    }
    const from = event.shiftKey && selection ? selection.active.row : row;
    const origin = { row: from, column: 0 };
    const head = { row, column: size.columns - 1 };
    const removes =
      !event.shiftKey &&
      addsRange(event) &&
      selection !== null &&
      coversAll(selection, { top: row, bottom: row, left: 0, right: size.columns - 1 });
    // Shift keeps the earlier ranges, as it does on a cell.
    if (event.shiftKey && selection) setSelection({ ...selection, active: origin, head });
    else if (removes) setSelection(subtracting(selection, { from: origin, to: head }));
    else if (addsRange(event) && selection) setSelection(extendTo(adding(selection, origin), head));
    else setSelection(ranging(origin, head));
    dragRef.current = {
      origin,
      rows: true,
      textAnchor: null,
      ranging: row !== from,
      removingFrom: removes ? selection : null,
    };
    drag({ x: event.clientX, y: event.clientY });
  }

  // The row picked shows as the whole row selected, with no cell active in
  // it, and its number as its cells (see PickedRowOutline).
  const shown: readonly Bounds[] =
    pickedRow !== null
      ? [{ top: pickedRow, bottom: pickedRow, left: 0, right: size.columns - 1 }]
      : selection
        ? areas(selection)
        : [];
  const ranged = pickedRow !== null || (selection !== null && isRange(selection));
  // One edge around the ranges' cells, but not the active cell's range of
  // just that cell, which has the cell's own outline.
  const outlined =
    selection && samePosition(selection.active, selection.head) ? shown.slice(0, -1) : shown;
  // The rows being marked are tinted yellow, apart from the selection's lime.
  const marked = new Set(picking?.marked);
  // The selected cells' rows and columns: their numbers and headers are
  // tinted, as the active cell's row is (see EditableCell).
  const rowSelected = (row: number) => shown.some((area) => row >= area.top && row <= area.bottom);
  const columnSelected = (column: number) =>
    shown.some((area) => column >= area.left && column <= area.right);
  const tint = "bg-focus/8";
  // As a range's cells are (see EditableCell).
  const pickedTint = "bg-focus/15";
  // As the active cell's (see EditableCell).
  const headerOutline = (header: HeaderCell) =>
    activeHeader === header ? "outline-2 -outline-offset-2 outline-focus" : "";
  /** Keeps `header`'s menu, while it has one, for the keyboard to open. */
  const menuRef = (header: HeaderCell) => (menu: HeaderMenuHandle | null) => {
    menusRef.current.set(header, menu);
  };

  return (
    <>
      <TableFrame
        ref={gridRef}
        role="grid"
        tabIndex={0}
        aria-rowcount={rows.length + 1}
        aria-multiselectable
        aria-activedescendant={
          selection
            ? cellId(selection.active)
            : activeHeader !== null
              ? headerId(activeHeader)
              : undefined
        }
        onKeyDown={handleKeyDown}
        onFocus={(event) => {
          // Tabbing into the grid starts at its first cell, or without rows,
          // its first header. A click focuses it too, but one on a cell or a
          // header makes that active, and one elsewhere, nothing. While
          // picking, it picks nothing: the keys start from the rows being
          // marked (see handlePickingKey).
          if (
            event.target !== event.currentTarget ||
            selection !== null ||
            activeHeader !== null ||
            picking !== null ||
            !event.currentTarget.matches(":focus-visible")
          )
            return;
          if (size.rows > 0) setSelection(collapsed({ row: 0, column: 0 }));
          else activateHeader(0);
        }}
        className="outline-none"
      >
        <TableHeader role="rowgroup">
          {table.getHeaderGroups().map((group) => (
            <HeaderRow
              key={group.id}
              ref={headerRowRef}
              role="row"
              aria-rowindex={1}
              template={template}
            >
              {/* The row numbers' header, with the corner's menu. */}
              <CornerCell
                id={headerId("corner")}
                role="columnheader"
                onMouseDown={menus && ((event) => handleHeaderPress("corner", event))}
                className={headerOutline("corner")}
              >
                {menus?.corner({
                  menuRef: menuRef("corner"),
                  onDone: () => leaveHeader(0),
                })}
              </CornerCell>
              {group.headers.map((header, column) => {
                const { headerMenu } = header.column.columnDef.meta!;
                const label = <table.FlexRender header={header} />;
                return (
                  <HeaderCell
                    key={header.id}
                    id={headerId(column)}
                    role="columnheader"
                    aria-sort={menus && sortedBy(menus.sort, headerMenu)}
                    onMouseDown={(event) => handleHeaderPress(column, event)}
                    className={`${columnSelected(column) ? tint : ""} ${menus ? "" : "px-2"} ${headerOutline(column)}`}
                  >
                    {menus
                      ? menus.render(headerMenu, {
                          label,
                          menuRef: menuRef(column),
                          onDone: () => leaveHeader(column),
                        })
                      : label}
                  </HeaderCell>
                );
              })}
            </HeaderRow>
          ))}
        </TableHeader>

        <div
          ref={bodyRef}
          role="rowgroup"
          className="relative"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index]!;
            return (
              <TableRow
                key={item.key}
                role="row"
                aria-rowindex={item.index + 2}
                template={template}
                className={`absolute inset-x-0 ${marked.has(row.id) ? "bg-amber/20" : ""}`}
                style={{
                  // Placed with top, not a transform: the edited cell's popups
                  // are anchored to it (see EditableCell), and Firefox places
                  // them wrongly against a transformed anchor.
                  top: item.start - scrollMargin,
                }}
              >
                {/* Its number heads the row for screen readers too, under the
                  corner's header. The keyboard selects a row with Home, then
                  Shift+End. */}
                <RowNumberCell
                  role="rowheader"
                  onMouseDown={(event) => handleRowPress(item.index, event)}
                  className={
                    item.index === pickedRow ? pickedTint : rowSelected(item.index) ? tint : ""
                  }
                >
                  {rowNumbers[item.index]}
                </RowNumberCell>
                {leafColumns.map((leafColumn, column) => {
                  const meta = leafColumn.columnDef.meta!;
                  const editor = meta.editor;
                  const position = { row: item.index, column };
                  const selected = shown.some((area) => contains(area, position));
                  const edited = editingAt && samePosition(editingAt, position) ? editing : null;
                  const editText = editor?.editText(row, locales);
                  const display = meta.display(row, locales);
                  return (
                    <EditableCell
                      key={leafColumn.id}
                      id={cellId(position)}
                      display={display}
                      highlights={
                        pattern
                          ? matchesIn(cellPattern(pattern, meta, row, locales), display)
                          : undefined
                      }
                      note={meta.note?.(row, noteContext)}
                      align={meta.align}
                      tabular={meta.tabular}
                      editText={editText}
                      active={
                        picking === null &&
                        selection !== null &&
                        samePosition(selection.active, position)
                      }
                      selected={selected}
                      inRange={ranged && selected}
                      inActiveRow={
                        selection !== null && !ranged && selection.active.row === item.index
                      }
                      editing={
                        edited && editor
                          ? {
                              text: edited.text ?? editor.editText(edited.row, locales),
                              label: String(leafColumn.columnDef.header),
                              prefix: editor.prefix && {
                                text: edited.prefix ?? editor.prefix.editText(edited.row),
                                label: editor.prefix.label,
                                textFor: editor.prefix.editText(edited.row),
                                rewrite:
                                  editor.prefix.rewrite &&
                                  ((text, from, to) =>
                                    editor.prefix!.rewrite!(text, from, to, edited.row, context)),
                              },
                              start: edited.start,
                              typed: edited.text !== undefined || edited.prefix !== undefined,
                              menu: editor.menu?.(context),
                              paused: ranged,
                              inputRef,
                              submit: (text, create, prefix) =>
                                submit(edited.row, row, editor, text, create, prefix),
                              finish: (how) => finishEditing(position, how),
                              history: onUndoOrRedo,
                              handleRef: editHandleRef,
                              onModifiedChange: setEditModified,
                            }
                          : undefined
                      }
                      onPress={(event, offset) => handlePress(position, event, offset)}
                    />
                  );
                })}
              </TableRow>
            );
          })}
          {pickedRow !== null ? (
            <PickedRowOutline row={pickedRow} template={template} />
          ) : (
            ranged && <SelectionOutline edge={outline(outlined)} template={template} />
          )}
          {/* Not while picking: the row picked isn't what the total is of. */}
          <RangeTotal total={picking === null ? total : null} template={template} />
        </div>
      </TableFrame>
      {/* After the grid, so it's after it from the keyboard too. */}
      {actionBar?.render(barActions(actionBar))}
    </>
  );
}

/**
 * The edge around the selected cells (see `outline`), drawn over their boxes,
 * lines and all, as the active cell's outline is, so they meet: each cell's
 * box is its row and the line below it, which is the top of the next row.
 * `template` is the grid's (see `gridTemplate`).
 */
function SelectionOutline({ edge, template }: { edge: Outline; template: string }) {
  // Grid lines count from 1, and the row numbers' track comes first.
  return (
    <>
      {edge.across.map(({ row, left, right }, index) => (
        <OutlineLine key={`across${index}`} top={row * ROW_HEIGHT} height={1} template={template}>
          <div className="bg-focus" style={{ gridColumn: `${left + 2} / ${right + 3}` }} />
        </OutlineLine>
      ))}
      {edge.down.map(({ column, side, top, bottom }, index) => (
        <OutlineLine
          key={`down${index}`}
          top={top * ROW_HEIGHT}
          height={(bottom - top + 1) * ROW_HEIGHT + 1}
          template={template}
        >
          <div
            className={`border-focus ${side === "left" ? "border-l" : "border-r"}`}
            style={{ gridColumn: column + 2 }}
          />
        </OutlineLine>
      ))}
    </>
  );
}

/**
 * The row picked while marking (see `Picking`): lined only above and below,
 * across its number too, over its cells' boxes as `SelectionOutline` is.
 */
function PickedRowOutline({ row, template }: { row: number; template: string }) {
  return (
    <OutlineLine top={row * ROW_HEIGHT} height={ROW_HEIGHT + 1} template={template}>
      <div className="border-y border-focus" style={{ gridColumn: "1 / -1" }} />
    </OutlineLine>
  );
}

/**
 * A line of an outline: the grid's columns, from `top` and `height` high,
 * for the line to place itself in.
 */
function OutlineLine({
  top,
  height,
  template,
  children,
}: {
  top: number;
  height: number;
  template: string;
  children: ReactNode;
}) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 grid"
      style={{ gridTemplateColumns: template, top, height }}
    >
      {children}
    </div>
  );
}

/** What the selected cells come to: what to say, and the cell to say it under. */
type SelectionTotal = { text: string; column: number; under: number };

/**
 * What `selection`'s cells come to, while they're several cells of one
 * column, which has a total (see the columns' `total`) with something to
 * say of them: said under the last of them. Null otherwise.
 */
function selectionTotal(
  selection: GridSelection,
  rows: readonly TransactionRow[],
  context: TotalContext,
): SelectionTotal | null {
  const cells = columnCells(selection);
  if (cells === null || cells.rows.length < 2) return null;
  const text = columns[cells.column]!.meta!.total?.(
    cells.rows.map((row) => rows[row]!),
    rows[selection.active.row]!,
    context,
  );
  return text == null ? null : { text, column: cells.column, under: cells.rows.at(-1)! };
}

/**
 * `selectionTotal`, but only worked out again for another selection, other
 * rows, another way to total them or other locales to write it in: what it
 * came to last is kept.
 */
function totalFinder() {
  let last: {
    selection: GridSelection;
    rows: readonly TransactionRow[];
    context: TotalContext;
    total: SelectionTotal | null;
  } | null = null;
  return (selection: GridSelection, rows: readonly TransactionRow[], context: TotalContext) => {
    if (
      last === null ||
      !sameSelection(last.selection, selection) ||
      last.rows !== rows ||
      last.context.amountTotalOf !== context.amountTotalOf ||
      last.context.locales !== context.locales
    )
      last = { selection, rows, context, total: selectionTotal(selection, rows, context) };
    return last.total;
  };
}

/** The total's label among the tooltips (see `useTooltips`): the only one of its set. */
const TOTAL_TOOLTIP = "total";

/**
 * What the selected cells of a column come to (see `selectionTotal`): a
 * label under the last of them, starting where the cell does. It's drawn in
 * the grid as the ranges' outlines are, rather than as a popup of a cell
 * like an edit's error, since its cell may be scrolled far out of view and
 * not rendered. Presses go through it to the cells under it.
 *
 * It comes and goes as the action bar's tooltips do (see `useTooltips`): it
 * fades in a moment after there's a total, rather than flickering under a
 * selection on its way to somewhere else, and fades out once there's none.
 * A total that comes just after one went shows at once. While it shows, it
 * follows the total at once.
 */
function RangeTotal({ total, template }: { total: SelectionTotal | null; template: string }) {
  const has = total !== null;
  // The one tooltip there is to show: wanted while there's a total.
  const tooltips = useTooltips();
  const want = useEffectEvent(() => tooltips.hover(TOTAL_TOOLTIP));
  const hide = useEffectEvent(() => tooltips.hide());
  useEffect(() => {
    if (!has) return;
    want();
    return () => hide();
  }, [has]);
  const open = has && tooltips.shown !== null;
  // It fades in and out, but not when it's back just after it went.
  const fades = !(open && tooltips.shown!.swapped);
  // The last there was: what fades out, once there's none.
  const [last, setLast] = useState(total);
  if (has && total !== last) setLast(total);
  const drawn = total ?? last;
  if (drawn === null) return null;

  return (
    <div
      role="presentation"
      className="pointer-events-none absolute inset-x-0 grid"
      // Below the cell's box, which ends with the line under its row.
      style={{ gridTemplateColumns: template, top: (drawn.under + 1) * ROW_HEIGHT + 1 }}
    >
      <div
        // Shaped as an edit's error is (see EditableCell).
        className={`mt-1 w-max rounded-md border border-line bg-surface px-2 py-1 font-sans text-xs leading-4 whitespace-nowrap text-ink tabular-nums shadow-sm ${
          open ? "opacity-100" : "invisible opacity-0"
        } ${fades ? TOOLTIP_FADE : ""}`}
        // Grid lines count from 1, and the row numbers' track comes first.
        style={{ gridColumn: drawn.column + 2 }}
      >
        {drawn.text}
      </div>
    </div>
  );
}

/** Whether a press adds a range to those selected: with Ctrl, or Cmd on a Mac. */
function addsRange(event: MouseEvent) {
  return event.ctrlKey || event.metaKey;
}

/**
 * A key that types a character, rather than a shortcut or a control key.
 * AltGr types characters too, though Windows also reports it as Ctrl+Alt.
 */
function isTypedCharacter(event: KeyboardEvent) {
  const shortcut =
    event.metaKey || ((event.ctrlKey || event.altKey) && !event.getModifierState("AltGraph"));
  return [...event.key].length === 1 && !shortcut;
}

export default TransactionsTable;
