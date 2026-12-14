import { describe, expect, it } from "vitest";
import type { TransactionRow } from "../../db/queries/transactions.ts";
import { READER_LOCALES } from "../../lib/money.ts";
import {
  describeDelete,
  describeEdit,
  describeMark,
  describeUnmark,
  MAX_NAME_LENGTH,
  MAX_VALUE_LENGTH,
} from "./describe.ts";
import type { TransactionChange } from "./TransactionsTable.tsx";

const row = (overrides: Partial<TransactionRow> = {}): TransactionRow => ({
  id: "t1",
  naive_date: "2026-10-09",
  account_name: "Everyday Checking",
  counterparty: "Corner Market",
  category: "Groceries",
  amount: -4620,
  decimals: 2,
  currency: "USD",
  remarks: null,
  transfer_account: null,
  duplicate_of: null,
  ...overrides,
});
const CONTEXT = {
  locales: READER_LOCALES,
  categories: ["Dining out", "Groceries"],
  accounts: ["Everyday Checking", "Savings"],
  currencies: [
    { code: "EUR", stored_decimals: 2 },
    { code: "USD", stored_decimals: 2 },
  ],
};

/** Finds `rows` by id, as describeEdit asks. */
const byId = (rows: readonly TransactionRow[]) => (id: string) =>
  rows.find((row) => row.id === id)!;

const describeOne = (change: Omit<TransactionChange, "id">, before = row()) =>
  describeEdit([{ id: before.id, ...change }], byId([before]), CONTEXT);

describe("describeEdit", () => {
  it.each<[string, Omit<TransactionChange, "id">, string]>([
    [
      "a category",
      { field: "category", patch: { category: "Dining out" } },
      "category of Corner Market: Groceries → Dining out",
    ],
    [
      "a category cleared",
      { field: "category", patch: { category: null } },
      "category of Corner Market: Groceries → none",
    ],
    [
      "a new category",
      { field: "category", patch: { category: "Coffee" } },
      "category of Corner Market: Groceries → Coffee (new)",
    ],
    [
      "an existing category in another case",
      { field: "category", patch: { category: "dining out" } },
      "category of Corner Market: Groceries → dining out",
    ],
    [
      "an amount, with its currency",
      { field: "amount", patch: { currency: "USD", amount: -1250, decimals: 2 } },
      "amount of Corner Market: $46.20 → $12.50",
    ],
    [
      "an amount made money in",
      { field: "amount", patch: { currency: "USD", amount: 4620, decimals: 2 } },
      "amount of Corner Market: $46.20 → +$46.20",
    ],
    [
      "an amount in another currency",
      { field: "amount", patch: { currency: "JPY", amount: -1250, decimals: 0 } },
      "amount of Corner Market: $46.20 → ¥1,250",
    ],
    [
      "an amount cleared, as an empty cell",
      { field: "amount", patch: { currency: "USD", amount: 0, decimals: 2 } },
      "amount of Corner Market: $46.20 → none",
    ],
    [
      "an amount in a currency without a symbol",
      { field: "amount", patch: { currency: "CHF", amount: -1250, decimals: 2 } },
      "amount of Corner Market: $46.20 → CHF 12.50",
    ],
    [
      "a date",
      { field: "naive_date", patch: { naive_date: "2026-10-01" } },
      "date of Corner Market: 2026-10-09 → 2026-10-01",
    ],
    [
      "an account",
      { field: "account_name", patch: { account_name: "Savings" } },
      "account of Corner Market: Everyday Checking → Savings",
    ],
    [
      "a counterparty, named as it was",
      { field: "counterparty", patch: { counterparty: "Corner Shop" } },
      "counterparty of Corner Market: Corner Market → Corner Shop",
    ],
  ])("describes %s with its values", (_, change, expected) => {
    expect(describeOne(change)).toBe(expected);
  });

  it("names the currency of an empty amount that changes only its currency", () => {
    expect(
      describeOne(
        { field: "amount", patch: { currency: "EUR", amount: 0, decimals: 2 } },
        row({ amount: 0 }),
      ),
    ).toBe("currency of Corner Market: USD → EUR");
  });

  it("only says the remarks changed, without their values", () => {
    expect(describeOne({ field: "remarks", patch: { remarks: "split with Sam" } })).toBe(
      "a change to the remarks of Corner Market",
    );
  });

  it("names a transaction by its counterparty up to the longest length", () => {
    const counterparty = "x".repeat(MAX_NAME_LENGTH);

    expect(
      describeOne({ field: "category", patch: { category: null } }, row({ counterparty })),
    ).toBe(`category of ${counterparty}: Groceries → none`);
  });

  it("calls a transaction with a longer counterparty just a transaction", () => {
    const counterparty = "x".repeat(MAX_NAME_LENGTH + 1);

    expect(
      describeOne({ field: "category", patch: { category: null } }, row({ counterparty })),
    ).toBe("category of a transaction: Groceries → none");
  });

  it("cuts off long values", () => {
    const description = describeOne({
      field: "account_name",
      patch: { account_name: "a".repeat(MAX_VALUE_LENGTH + 10) },
    });

    expect(description).toBe(
      `account of Corner Market: Everyday Checking → ${"a".repeat(MAX_VALUE_LENGTH - 1)}…`,
    );
  });

  it("counts the cells and transactions of a cleared range", () => {
    const rows = [row(), row({ id: "t2", remarks: "weekly" })];

    expect(
      describeEdit(
        [
          { id: "t1", field: "category", patch: { category: null } },
          { id: "t2", field: "category", patch: { category: null } },
          { id: "t2", field: "remarks", patch: { remarks: null } },
        ],
        byId(rows),
        CONTEXT,
      ),
    ).toBe("clearing 3 cells in 2 transactions");
  });

  // Delete on a range sets its amounts to 0, which is stored as a number, not empty
  it("counts amounts set to 0 in a cleared range as cleared", () => {
    expect(
      describeEdit(
        [
          { id: "t1", field: "category", patch: { category: null } },
          { id: "t1", field: "amount", patch: { currency: "USD", amount: 0, decimals: 2 } },
        ],
        byId([row()]),
        CONTEXT,
      ),
    ).toBe("clearing 2 cells in 1 transaction");
  });

  it("counts other changes to several cells as changes", () => {
    expect(
      describeEdit(
        [
          { id: "t1", field: "category", patch: { category: null } },
          { id: "t1", field: "counterparty", patch: { counterparty: "Corner Shop" } },
        ],
        byId([row()]),
        CONTEXT,
      ),
    ).toBe("changes to 2 cells in 1 transaction");
  });
});

describe("describeDelete", () => {
  it("names one transaction by its counterparty", () => {
    expect(describeDelete([row()])).toBe("deleting Corner Market");
  });

  it("calls one with a longer counterparty just a transaction", () => {
    expect(describeDelete([row({ counterparty: "x".repeat(MAX_NAME_LENGTH + 1) })])).toBe(
      "deleting a transaction",
    );
  });

  it("counts several", () => {
    expect(describeDelete([row(), row({ id: "t2" }), row({ id: "t3" })])).toBe(
      "deleting 3 transactions",
    );
  });
});

describe("describeMark", () => {
  it.each([
    ["duplicate", "marking Corner Market as a duplicate"],
    ["transfer", "marking Corner Market as a transfer"],
  ] as const)("names one transaction marked as a %s by its counterparty", (kind, text) => {
    expect(describeMark(kind, [row()])).toBe(text);
  });

  it("calls one with a longer counterparty just a transaction", () => {
    expect(
      describeMark("duplicate", [row({ counterparty: "x".repeat(MAX_NAME_LENGTH + 1) })]),
    ).toBe("marking a transaction as a duplicate");
  });

  it("counts several", () => {
    expect(describeMark("duplicate", [row(), row({ id: "t2" }), row({ id: "t3" })])).toBe(
      "marking 3 transactions as duplicates",
    );
  });
});

describe("describeUnmark", () => {
  it("names one transaction, or counts several", () => {
    expect(describeUnmark("transfer", [row()])).toBe("unmarking Corner Market as a transfer");
    expect(describeUnmark("duplicate", [row(), row({ id: "t2" })])).toBe(
      "unmarking 2 transactions as duplicates",
    );
  });
});
