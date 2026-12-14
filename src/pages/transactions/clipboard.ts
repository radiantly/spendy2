/**
 * The transactions' cells as the clipboard has them: tab-separated text, a
 * line to a row, as spreadsheets copy and paste. Each cell is its edit text,
 * as editing it shows, so what's copied pastes back as it was.
 */

import type { TransactionRow } from "../../db/queries/transactions.ts";
import type { CurrencyLocales } from "../../lib/money.ts";
import type { TransactionColumnMeta } from "./columns.ts";

/**
 * What a cell copies as: its edit text, with the prefix before it where
 * there's one, as `USD 1,234.50`. An empty cell is empty, prefix and all, as
 * it's cleared. A column that can't be edited copies what it shows, amounts
 * written in `locales`.
 */
export function copyText(
  meta: TransactionColumnMeta,
  row: TransactionRow,
  locales: CurrencyLocales,
) {
  const { editor } = meta;
  if (!editor) return meta.display(row, locales);
  const text = editor.editText(row, locales);
  return editor.prefix && text !== "" ? `${editor.prefix.editText(row)} ${text}` : text;
}

/** Characters that would be read as ending a cell or a line, or starting a quoted cell. */
const NEEDS_QUOTES = /[\t\n\r"]/;

/**
 * `cells`, a list of rows, as tab-separated text, a line to a row. A cell
 * with a tab, a line break or a quote in it is quoted, its quotes doubled,
 * as Excel does.
 */
export function tabSeparated(cells: readonly (readonly string[])[]) {
  return cells
    .map((row) =>
      row
        .map((cell) => (NEEDS_QUOTES.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell))
        .join("\t"),
    )
    .join("\n");
}

/**
 * Tab-separated text as cells, a list of rows, as `tabSeparated` writes it,
 * and spreadsheets copy: a cell starting with a quote is quoted, to the
 * quote that ends it, with its quotes doubled, and can have tabs and line
 * breaks in it. Lines end in `\n` or `\r\n`, and a line break ending the
 * text, as Excel copies, ends the last row rather than starting another.
 * Rows can have different numbers of cells.
 */
export function cellsOf(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at <= text.length) {
    let cell: string;
    if (text[at] === '"') {
      // Quoted: up to a quote that isn't doubled.
      cell = "";
      at++;
      for (;;) {
        const quote = text.indexOf('"', at);
        if (quote === -1) {
          // Never closed: the rest is the cell, as it is.
          cell += text.slice(at);
          at = text.length;
          break;
        }
        cell += text.slice(at, quote);
        at = quote + 1;
        if (text[at] !== '"') break;
        cell += '"';
        at++;
      }
      // Anything after the closing quote, up to the cell's end, is the cell's too.
      const end = cellEnd(text, at);
      cell += text.slice(at, end);
      at = end;
    } else {
      const end = cellEnd(text, at);
      cell = text.slice(at, end);
      at = end;
    }
    row.push(cell);
    if (text[at] === "\t") {
      at++;
      continue;
    }
    rows.push(row);
    row = [];
    if (at >= text.length) break;
    // A line break: \r\n, \n, or a lone \r.
    at += text.startsWith("\r\n", at) ? 2 : 1;
    if (at === text.length) break;
  }
  return rows;
}

const CELL_END = /[\t\r\n]/g;

/** Where the cell starting at `at` ends: at a tab, a line break, or the end. */
function cellEnd(text: string, at: number) {
  // Searching on from `at`, rather than in a copy of the rest: a paste can be long.
  CELL_END.lastIndex = at;
  return CELL_END.exec(text)?.index ?? text.length;
}

/**
 * A pasted cell's prefix and text, for a column whose edit has a prefix
 * (see prefix.ts): `USD 1,234.50` is `USD` and `1,234.50`. Letters before
 * anything else are the prefix, as typing them would make them; without
 * any, there's no prefix, and the cell keeps its own.
 */
export function splitPrefix(text: string): { prefix?: string; text: string } {
  const match = /^\s*(\p{L}+)\s*(.*)$/su.exec(text);
  return match ? { prefix: match[1]!, text: match[2]! } : { text };
}
