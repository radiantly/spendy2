import { createColumnHelper, tableFeatures } from "@tanstack/react-table";
import type {
  Currency,
  EditableTransactionField,
  TransactionPatch,
  TransactionRow,
} from "../../db/queries/transactions.ts";
import {
  currencyLocale,
  formatMoney,
  roundsToZero,
  type CurrencyLocales,
} from "../../lib/money.ts";
import {
  amountEditText,
  mapResult,
  parseAccount,
  parseAmount,
  parseCategory,
  parseCounterparty,
  parseCurrency,
  parseNaiveDate,
  parseRemarks,
  rewriteAmount,
  type ParseResult,
} from "./fields.ts";
import { amountTotalLabel, type AmountTotal } from "./amountTotal.ts";
import type { DisplayAmount } from "./displayAmount.ts";
import { marksNote } from "./marks.ts";
import type { MenuConfig } from "./menu.ts";
import type { MenuColumn } from "./view.ts";

export type CellEditor = {
  field: EditableTransactionField;
  /** The text the input starts with, amounts written in `locales` (see `CurrencyLocales`). */
  editText: (row: TransactionRow, locales: CurrencyLocales) => string;
  /**
   * Gives the edit a prefix before the text, in an input of its own, like
   * the currency in `USD 10.00` (see prefix.ts): the prefix an edit starts
   * with, and the input's label.
   */
  prefix?: {
    editText: (row: TransactionRow) => string;
    label: string;
    /**
     * The text, written for prefix `from`, as written for prefix `to`,
     * while `row`'s cell is edited: an amount in the locale of the currency
     * it's now in. Null while `to` isn't a prefix to write it for (a
     * currency's code half typed), so it stays written for `from`. Without
     * it, the text stays as typed whatever the prefix.
     */
    rewrite?: (
      text: string,
      from: string,
      to: string,
      row: TransactionRow,
      context: EditContext,
    ) => string | null;
  };
  /**
   * The columns to store for the text typed into `row`'s cell, or why it
   * can't be. `create` is set when the user picked the menu's create item.
   * `prefix` is the prefix as edited; without it, the cell's own is kept.
   */
  parse: (
    text: string,
    row: TransactionRow,
    context: EditContext & { create: boolean; prefix?: string },
  ) => ParseResult<TransactionPatch>;
  /** Makes the cell a combobox: an input with a menu of options. */
  menu?: (context: EditContext) => MenuConfig;
};

/** Data the editors need from outside the row. */
export type EditContext = {
  categories: readonly string[];
  accounts: readonly string[];
  currencies: readonly Currency[];
  /** The locales amounts are written in (see `CurrencyLocales`). */
  locales: CurrencyLocales;
};

/**
 * The code of the currency an amount cell's prefix names, as `parseAmountIn`
 * reads it: the row's own when it's empty. Null if it names none.
 */
function currencyCodeIn(prefix: string, row: TransactionRow, currencies: readonly Currency[]) {
  if (prefix.trim() === "") return row.currency;
  const parsed = parseCurrency(prefix, currencies);
  return parsed.ok ? parsed.value.code : null;
}

/**
 * `row`'s amount as typed, in the currency whose code is `code`, or the
 * row's own if there's none (or it's empty). The row's own currency keeps
 * the decimals its amount is stored with. Read as written in that
 * currency's locale: an edit rewrites the amount in it as its currency
 * changes (see the amount column's `rewrite`), and a paste copied from
 * another cell has it so.
 */
function parseAmountIn(
  text: string,
  code: string | undefined,
  row: TransactionRow,
  currencies: readonly Currency[],
  locales: CurrencyLocales,
): ParseResult<TransactionPatch> {
  let currency: Currency = { code: row.currency, stored_decimals: row.decimals };
  if (code !== undefined && code.trim() !== "") {
    const parsed = parseCurrency(code, currencies);
    if (!parsed.ok) return parsed;
    if (parsed.value.code !== row.currency) currency = parsed.value;
  }
  return mapResult(
    parseAmount(text, currency.stored_decimals, currencyLocale(currency.code, locales)),
    (amount) => ({
      currency: currency.code,
      amount,
      decimals: currency.stored_decimals,
    }),
  );
}

/** What the notes are worked out from, besides the row. */
export type NoteContext = {
  /** A shown transaction's row number, by id. */
  rowNumberOf: (id: string) => number | undefined;
  /** The row's amount in the currency its account displays in (see `DisplayAmount`). */
  displayAmountOf: (row: TransactionRow) => DisplayAmount | null;
  /** The locales amounts are written in (see `CurrencyLocales`). */
  locales: CurrencyLocales;
};

/**
 * What a row says of its amount, for one in another currency than its
 * account displays in: its amount in that currency, in brackets, `($15.63)`. One the exchange rates made, rather than a
 * conversion stored, is about that much: `(≈ $15.63)`. Null when it has
 * neither, and when it needs none.
 */
export function displayAmountNote(row: TransactionRow, { displayAmountOf, locales }: NoteContext) {
  const display = displayAmountOf(row);
  if (display === null || display.amount === null) return null;
  const amount = formatMoney(display.amount, display.currency, locales, { sign: "in" });
  return `(${display.estimated ? "≈ " : ""}${amount})`;
}

/**
 * What a row's remarks cell says after its remarks: what it's marked as (see
 * `marksNote`), then its amount in its account's currency (see
 * `displayAmountNote`). Null when it has neither.
 */
export function remarksNote(row: TransactionRow, context: NoteContext) {
  const notes = [marksNote(row, context.rowNumberOf), displayAmountNote(row, context)];
  return notes.filter((note) => note !== null).join(" ") || null;
}

/** What a column's total is worked out from, besides the rows. */
export type TotalContext = {
  /** What rows' amounts come to, `active` being the active cell's row (see `amountTotals`). */
  amountTotalOf: (rows: readonly TransactionRow[], active: TransactionRow) => AmountTotal | null;
  /** The locales amounts are written in (see `CurrencyLocales`). */
  locales: CurrencyLocales;
};

export type TransactionColumnMeta = {
  /** The column's CSS grid track. */
  track: string;
  align?: "end";
  /** For numbers: tabular figures, so digits line up. */
  tabular?: boolean;
  /** What the cell shows, amounts written in `locales` (see `CurrencyLocales`). */
  display: (row: TransactionRow, locales: CurrencyLocales) => string;
  /**
   * The locale the cell's number is written in (the reader's when
   * undefined), for a column of amounts: a search finds digits typed
   * together across its group separators (see search.ts).
   */
  writtenIn?: (row: TransactionRow, locales: CurrencyLocales) => string | undefined;
  /**
   * What the cell shows after that, greyed and only while it isn't edited:
   * what's worked out about the row, rather than typed in.
   */
  note?: (row: TransactionRow, context: NoteContext) => string | null;
  /**
   * What the table says under the column's cells while several of them, and
   * no others, are selected: what those of `rows` come to, `active` being
   * the active cell's row. Null when there's nothing to say of them.
   */
  total?: (
    rows: readonly TransactionRow[],
    active: TransactionRow,
    context: TotalContext,
  ) => string | null;
  /** Absent for read-only columns. */
  editor?: CellEditor;
  /** Its header's menu, for sorting or filtering the transactions by the column. */
  headerMenu: MenuColumn;
};

export const features = tableFeatures({ columnMeta: {} as TransactionColumnMeta });

const helper = createColumnHelper<typeof features, TransactionRow>();

export const columns = helper.columns([
  helper.accessor("naive_date", {
    header: "Date",
    meta: {
      track: "minmax(6.5rem, 7rem)",
      tabular: true,
      headerMenu: "date",
      display: (row) => row.naive_date,
      editor: {
        field: "naive_date",
        editText: (row) => row.naive_date,
        parse: (text) => mapResult(parseNaiveDate(text), (naive_date) => ({ naive_date })),
      },
    },
  }),
  helper.accessor("account_name", {
    header: "Account",
    meta: {
      track: "minmax(7rem, 1.2fr)",
      headerMenu: "account",
      display: (row) => row.account_name,
      editor: {
        field: "account_name",
        editText: (row) => row.account_name,
        parse: (text, _row, { accounts }) =>
          mapResult(parseAccount(text, accounts), (account_name) => ({ account_name })),
        menu: ({ accounts }) => ({ options: accounts, noMatch: "No account found" }),
      },
    },
  }),
  helper.accessor("counterparty", {
    header: "Counterparty",
    meta: {
      track: "minmax(8rem, 2fr)",
      headerMenu: "counterparty",
      display: (row) => row.counterparty,
      editor: {
        field: "counterparty",
        editText: (row) => row.counterparty,
        parse: (text) => mapResult(parseCounterparty(text), (counterparty) => ({ counterparty })),
      },
    },
  }),
  helper.accessor("category", {
    header: "Category",
    meta: {
      track: "minmax(7rem, 1.2fr)",
      headerMenu: "category",
      display: (row) => row.category ?? "",
      editor: {
        field: "category",
        editText: (row) => row.category ?? "",
        parse: (text, _row, { categories, create }) =>
          mapResult(parseCategory(text, categories, create), (category) => ({ category })),
        menu: ({ categories }) => ({
          options: categories,
          createLabel: (name) => `Create category “${name}”`,
          noMatch: "No category found",
        }),
      },
    },
  }),
  helper.display({
    id: "amount",
    header: "Amount",
    meta: {
      track: "minmax(8rem, 1fr)",
      align: "end",
      tabular: true,
      headerMenu: "amount",
      // Zero shows as nothing, like any cleared cell: clearing an amount stores 0.
      writtenIn: (row, locales) => currencyLocale(row.currency, locales),
      display: (row, locales) =>
        roundsToZero(row, row.currency)
          ? ""
          : formatMoney(row, row.currency, locales, { sign: "in" }),
      total: (rows, active, { amountTotalOf, locales }) => {
        const total = amountTotalOf(rows, active);
        return total && amountTotalLabel(total, locales);
      },
      editor: {
        field: "amount",
        // The number; the currency is the prefix.
        editText: (row, locales) => amountEditText(row, currencyLocale(row.currency, locales)),
        prefix: {
          editText: (row) => row.currency,
          label: "Currency",
          // The number beside a code is always written in its currency's
          // locale, so what's typed reads as it looks, whichever it's in.
          rewrite: (text, from, to, row, { currencies, locales }) => {
            const codeOf = (prefix: string) => currencyCodeIn(prefix, row, currencies);
            const [fromCode, toCode] = [codeOf(from), codeOf(to)];
            if (toCode === null) return null;
            return fromCode === null
              ? text
              : rewriteAmount(
                  text,
                  currencyLocale(fromCode, locales),
                  currencyLocale(toCode, locales),
                );
          },
        },
        parse: (text, row, { currencies, locales, prefix }) =>
          parseAmountIn(text, prefix, row, currencies, locales),
      },
    },
  }),
  helper.accessor("remarks", {
    header: "Remarks",
    meta: {
      track: "minmax(8rem, 2.5fr)",
      headerMenu: "remarks",
      display: (row) => row.remarks ?? "",
      note: remarksNote,
      editor: {
        field: "remarks",
        editText: (row) => row.remarks ?? "",
        parse: (text) => mapResult(parseRemarks(text), (remarks) => ({ remarks })),
      },
    },
  }),
]);
