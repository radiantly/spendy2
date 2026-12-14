/**
 * Searching the transactions' cells for text, or a regular expression: what
 * a search looks for, where it's found in a cell's text, to highlight, and
 * which cells it's found in, to go from one to the next.
 */

import type { TransactionRow } from "../../db/queries/transactions.ts";
import { groupSource } from "../../lib/localeNumbers.ts";
import type { CurrencyLocales } from "../../lib/money.ts";
import { columns, type TransactionColumnMeta } from "./columns.ts";
import type { ParseResult } from "./fields.ts";
import type { CellPosition } from "./grid.ts";

/**
 * What a search looks for, the action bar's or a column's filter's: `text`
 * as typed, or as a regular expression, in any case, or only in the case
 * typed.
 */
export type SearchQuery = { text: string; regex: boolean; matchCase: boolean };

export const EMPTY_SEARCH: SearchQuery = { text: "", regex: false, matchCase: false };

/** Where something was found in a text: from `start` up to `end`, as string offsets. */
export type TextRange = { start: number; end: number };

/**
 * A pattern that finds `text` as it is, but for digits typed together,
 * which it finds with a group separator (`group`, a pattern's source)
 * between any two of them too, as amounts show their thousands: `1234`
 * finds `1,234`.
 */
function literalSource(text: string, group: string) {
  // Splitting by a group keeps the runs of digits, at the odd indices.
  return text
    .split(/(\d+)/)
    .map((part, index) => (index % 2 === 0 ? RegExp.escape(part) : [...part].join(`(?:${group})?`)))
    .join("");
}

/**
 * What a search searches with: global patterns, to find every match, in
 * Unicode mode, so a match never splits a character.
 */
export type SearchPattern = {
  /** For a cell's text: digits typed together are found with commas between. */
  text: RegExp;
  /**
   * For an amount written in `locale` (see the columns' `writtenIn`):
   * digits typed together are found with its group separators between,
   * `1234` finding `1.234` in de-DE. A regular expression is as it is.
   */
  inLocale: (locale: string | undefined) => RegExp;
};

/**
 * The patterns `query` searches with, or why its regular expression can't
 * be one. Null while there's nothing to search for.
 */
export function searchPattern(query: SearchQuery): ParseResult<SearchPattern> | null {
  if (query.text === "") return null;
  const flags = query.matchCase ? "gu" : "giu";
  let text: RegExp;
  try {
    text = new RegExp(query.regex ? query.text : literalSource(query.text, ","), flags);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (query.regex) return { ok: true, value: { text, inLocale: () => text } };
  // Made once for each locale asked for: every amount cell asks.
  const byLocale = new Map<string, RegExp>();
  const inLocale = (locale: string | undefined) => {
    const group = groupSource(locale);
    let pattern = byLocale.get(group);
    if (pattern === undefined) {
      pattern = new RegExp(literalSource(query.text, group), flags);
      byLocale.set(group, pattern);
    }
    return pattern;
  };
  return { ok: true, value: { text, inLocale } };
}

/**
 * Which of `pattern`'s a cell is searched with: the one for its locale, for
 * a cell written in one (an amount), or the one for text.
 */
export function cellPattern(
  pattern: SearchPattern,
  meta: TransactionColumnMeta,
  row: TransactionRow,
  locales: CurrencyLocales,
) {
  return meta.writtenIn ? pattern.inLocale(meta.writtenIn(row, locales)) : pattern.text;
}

/**
 * Whether a text has what `query` looks for, as a filter by it keeps those
 * that do. Null while it looks for nothing, or its regular expression can't
 * be one: a filter by it keeps every text then. A match of nothing counts,
 * so `^$` keeps empty texts.
 */
export function textMatcher(query: SearchQuery): ((text: string) => boolean) | null {
  const pattern = searchPattern(query);
  if (pattern === null || !pattern.ok) return null;
  // Not global: a global pattern's test() carries on from its last match.
  const { source, flags } = pattern.value.text;
  const once = new RegExp(source, flags.replace("g", ""));
  return (text) => once.test(text);
}

/**
 * Where `pattern` matches in `text`, in order. A match of nothing (as `^`
 * or `a*` can be) is skipped: there's nothing there to show.
 */
export function matchesIn(pattern: RegExp, text: string): TextRange[] {
  const ranges: TextRange[] = [];
  for (const match of text.matchAll(pattern))
    if (match[0] !== "") ranges.push({ start: match.index, end: match.index + match[0].length });
  return ranges;
}

/**
 * Whether `matchesIn` would find anything: as it does, but without making
 * the matches, as every cell of every row is asked.
 */
function hasMatch(pattern: RegExp, text: string) {
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    if (match[0] !== "") return true;
    // A match of nothing would be found there again: go on from the next
    // character, a whole one.
    pattern.lastIndex = match.index + (text.codePointAt(match.index)! > 0xffff ? 2 : 1);
  }
  return false;
}

/**
 * Each row's cells' text, as they show it, by the locales its amounts are
 * written in and the row: worked out once for each, as an edit makes
 * another row of the one it changes.
 */
const shownTexts = new WeakMap<CurrencyLocales, WeakMap<TransactionRow, readonly string[]>>();

function shownTextsOf(row: TransactionRow, locales: CurrencyLocales) {
  let byRow = shownTexts.get(locales);
  if (byRow === undefined) {
    byRow = new WeakMap();
    shownTexts.set(locales, byRow);
  }
  let texts = byRow.get(row);
  if (texts === undefined) {
    texts = columns.map((column) => column.meta!.display(row, locales));
    byRow.set(row, texts);
  }
  return texts;
}

/** A cell as one number, in the order cells are searched: row by row, then left to right. */
const indexOf = ({ row, column }: CellPosition) => row * columns.length + column;

const cellAt = (index: number): CellPosition => ({
  row: Math.floor(index / columns.length),
  column: index % columns.length,
});

/**
 * The cells `pattern` finds something in, among the cells of `rows`, in
 * the order they're searched (see `indexOf`). The notes after their text
 * aren't searched. Amounts are searched as they're written in `locales`.
 */
export function findMatches(
  rows: readonly TransactionRow[],
  pattern: SearchPattern,
  locales: CurrencyLocales,
): number[] {
  const found: number[] = [];
  rows.forEach((row, index) => {
    shownTextsOf(row, locales).forEach((text, column) => {
      const cell = cellPattern(pattern, columns[column]!.meta!, row, locales);
      if (hasMatch(cell, text)) found.push(indexOf({ row: index, column }));
    });
  });
  return found;
}

/**
 * `findMatches`, but only worked out again for other rows, another pattern
 * or other locales: what was found last is kept.
 */
export function matchFinder() {
  let last: {
    rows: readonly TransactionRow[];
    pattern: SearchPattern;
    locales: CurrencyLocales;
    found: number[];
  } | null = null;
  return (rows: readonly TransactionRow[], pattern: SearchPattern, locales: CurrencyLocales) => {
    if (last?.rows !== rows || last.pattern !== pattern || last.locales !== locales)
      last = { rows, pattern, locales, found: findMatches(rows, pattern, locales) };
    return last.found;
  };
}

/** How many of `found` come before `index`: where it is, or would be, among them. */
function countBefore(found: readonly number[], index: number) {
  let low = 0;
  let high = found.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (found[middle]! < index) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Which way to go to another match: on, or back. */
export type SearchDirection = "next" | "previous";

/**
 * The cell `direction` of `from` among those `found` (see `findMatches`):
 * the first after it, or the last before it, going round from the last to
 * the first, or back. `from` itself counts too, while `inclusive`. With no
 * cell to go from, the first or the last. Null when nothing was found.
 */
export function nextMatch(
  found: readonly number[],
  from: CellPosition | null,
  direction: SearchDirection,
  inclusive = false,
): CellPosition | null {
  if (found.length === 0) return null;
  if (from === null) return cellAt(direction === "next" ? found[0]! : found.at(-1)!);
  const at = indexOf(from);
  if (direction === "next") {
    const after = countBefore(found, inclusive ? at : at + 1);
    return cellAt(found[after % found.length]!);
  }
  const before = countBefore(found, inclusive ? at + 1 : at) - 1;
  return cellAt(found.at(before)!);
}

/** Which of those `found` (see `findMatches`) `cell` is, counting from 1, if it's one. */
export function matchNumber(found: readonly number[], cell: CellPosition): number | null {
  const index = indexOf(cell);
  const before = countBefore(found, index);
  return found[before] === index ? before + 1 : null;
}
