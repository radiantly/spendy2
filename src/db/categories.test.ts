import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { downloadDatabase } from "../api/database.ts";
import { deriveKek } from "../lib/kek.ts";
import { EXPORT_KEY, SOURCE_HASH, TOKEN, transactionId } from "../test/fixtures.ts";
import {
  categoriesQuery,
  commitCategoryChange,
  describeCategoryChange,
  keepCategoriesInSync,
  onCategoryRenamed,
  type CategoryChange,
} from "./categories.ts";
import { openDatabase, type Database } from "./database.ts";
import type { DatabaseHistory } from "./databaseContext.ts";
import { EditHistory } from "./editHistory.ts";
import { createQueryClient, refreshAfterWrites } from "./queryClient.ts";
import { keepTransactionsInSync, transactionsQuery } from "./transactions.ts";

vi.mock("../api/database.ts", () => ({
  downloadDatabase: vi.fn(),
  downloadDatabasePart: vi.fn(),
  replaceDatabase: vi.fn(),
  appendDatabasePart: vi.fn(),
}));
vi.mock("../api/databaseUpdates.ts", () => ({ watchDatabase: vi.fn() }));

let database: Database;
let history: DatabaseHistory;
let queryClient: QueryClient;
let stop: () => void;

/**
 * Food with Dining out (under it, Coffee) and Groceries; Health with only
 * Pharmacy; Rent on its own. One transaction each for Coffee, Groceries
 * (spelled "groceries"), Pharmacy and Rent, two for Groceries in all.
 */
beforeEach(async () => {
  vi.mocked(downloadDatabase).mockResolvedValue({ success: false, code: "NOT_FOUND" });
  database = await openDatabase({
    username: "alice",
    token: TOKEN,
    kek: await deriveKek(EXPORT_KEY),
  });
  const categories: [string, string, string][] = [
    ["Coffee", "Coffee", "Dining out"],
    ["Groceries", "Groceries", "Food"],
    ["groceries", "Groceries", "Food"],
    ["Pharmacy", "Pharmacy", "Health"],
    ["Rent", "Rent", ""],
  ];
  await database.batch([
    { sql: "INSERT INTO accounts VALUES ('Checking', 'USD', 'Bank', NULL)" },
    { sql: "INSERT INTO sources (hash, remarks) VALUES (?, 'statement.csv')", bind: [SOURCE_HASH] },
    {
      sql: `INSERT INTO categories (name, parent) VALUES ('Food', NULL), ('Health', NULL),
        ('Dining out', 'Food'), ('Coffee', 'Dining out'), ('Groceries', 'Food'),
        ('Pharmacy', 'Health'), ('Rent', NULL)`,
    },
    ...categories.map(([spelled], index) => ({
      sql: `INSERT INTO transactions (id, source, account_name, currency, amount, counterparty,
        category, naive_date, sort_key)
        VALUES (?, ?, 'Checking', 'USD', -100, ?, ?, '2026-10-05', ?)`,
      bind: [transactionId(index + 1), SOURCE_HASH, `Shop ${index + 1}`, spelled, index],
    })),
  ]);
  queryClient = createQueryClient();
  history = new EditHistory(database);
  const stops = [
    refreshAfterWrites(queryClient, database),
    keepTransactionsInSync(queryClient, database, history),
    keepCategoriesInSync(queryClient, database, history),
  ];
  stop = () => stops.forEach((each) => each());
});
afterEach(() => {
  stop();
  database.close();
});

/**
 * Reads the settings' categories, and keeps them read again whenever
 * they're out of date, as while the settings show them.
 */
async function read() {
  const observer = new QueryObserver(queryClient, categoriesQuery(database));
  onTestFinished(observer.subscribe(() => {}));
  await vi.waitFor(() => expect(observer.getCurrentResult().data).toBeDefined());
}
/** The settings' categories as cached: `Name < parent (count)`. */
const cached = () =>
  queryClient
    .getQueryData(categoriesQuery(database).queryKey)!
    .map(({ name, parent, count }) => `${name} < ${parent} (${count})`);
/** The categories as stored, each with its parent: `Name < parent`. */
async function stored() {
  const rows = await database.query("SELECT name, parent FROM categories ORDER BY name");
  return rows.map(({ name, parent }) => `${String(name)} < ${String(parent)}`);
}
/** The transactions as stored: each one's category. */
async function storedTransactions() {
  const rows = await database.query("SELECT category FROM transactions ORDER BY sort_key");
  return rows.map(({ category }) => category);
}
/** Waits for what follows a write, an undo or a redo to be read. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

const commit = (change: CategoryChange) =>
  commitCategoryChange(queryClient, database, history, change);

describe("categoriesQuery", () => {
  it("lists every category with its parent and its own transactions, alphabetically", async () => {
    await read();

    expect(cached()).toEqual([
      "Coffee < Dining out (1)",
      "Dining out < Food (0)",
      "Food < null (0)",
      // Its transactions spell it in either case.
      "Groceries < Food (2)",
      "Health < null (0)",
      "Pharmacy < Health (1)",
      "Rent < null (1)",
    ]);
  });
});

describe("describeCategoryChange", () => {
  it("says what a change did, to follow Undid or Redid", () => {
    expect(describeCategoryChange({ kind: "move", name: "Rent", parent: "Food" })).toBe(
      "moving Rent under Food",
    );
    expect(describeCategoryChange({ kind: "move", name: "Coffee", parent: null })).toBe(
      "moving Coffee to the top level",
    );
    expect(describeCategoryChange({ kind: "rename", from: "Rent", to: "Housing" })).toBe(
      "renaming Rent to Housing",
    );
  });
});

describe("moving a category", () => {
  it("shows it moved at once, then stores it, its subcategories coming with it", async () => {
    await read();

    const committing = commit({ kind: "move", name: "Dining out", parent: "Rent" });

    expect(cached()).toContain("Dining out < Rent (0)");
    await committing;
    expect(await stored()).toEqual([
      "Coffee < Dining out",
      "Dining out < Rent",
      "Food < null",
      "Groceries < Food",
      "Health < null",
      "Pharmacy < Health",
      "Rent < null",
    ]);
  });

  it("moves a category to the top level", async () => {
    await commit({ kind: "move", name: "Coffee", parent: null });

    expect(await stored()).toContain("Coffee < null");
  });

  it("undoes and redoes a move", async () => {
    await commit({ kind: "move", name: "Rent", parent: "Health" });

    await history.undo();
    expect(await stored()).toContain("Rent < null");
    await history.redo();
    expect(await stored()).toContain("Rent < Health");
  });

  it("deletes a parent it leaves with nothing using it, which an undo brings back", async () => {
    await commit({ kind: "move", name: "Pharmacy", parent: null });

    expect(await stored()).not.toContain("Health < null");
    await history.undo();
    expect(await stored()).toEqual(expect.arrayContaining(["Health < null", "Pharmacy < Health"]));
  });

  it("refuses to put a category inside its own subcategory, reading them again", async () => {
    await read();

    await expect(commit({ kind: "move", name: "Food", parent: "Coffee" })).rejects.toThrow(
      "A category can't be inside its own subcategory",
    );

    expect(history.canUndo).toBe(false);
    await vi.waitFor(() => expect(cached()).toContain("Food < null (0)"));
    expect(await stored()).toContain("Food < null");
  });

  it("brings the transactions' menus up to date, undone and redone too", async () => {
    await queryClient.fetchQuery(transactionsQuery(database));
    const parentOf = (name: string) =>
      queryClient
        .getQueryData(transactionsQuery(database).queryKey)!
        .categories.find((category) => category.name === name)?.parent;

    await commit({ kind: "move", name: "Rent", parent: "Food" });
    expect(parentOf("Rent")).toBe("Food");

    await history.undo();
    await vi.waitFor(() => expect(parentOf("Rent")).toBe(null));
    await history.redo();
    await vi.waitFor(() => expect(parentOf("Rent")).toBe("Food"));
  });
});

describe("renaming a category", () => {
  it("shows it renamed at once, then renames it in its transactions and subcategories", async () => {
    await read();

    const committing = commit({ kind: "rename", from: "Food", to: "Eating" });

    expect(cached()).toEqual(
      expect.arrayContaining([
        "Eating < null (0)",
        "Dining out < Eating (0)",
        "Groceries < Eating (2)",
      ]),
    );
    await committing;
    expect(await stored()).toEqual([
      "Coffee < Dining out",
      "Dining out < Eating",
      "Eating < null",
      "Groceries < Eating",
      "Health < null",
      "Pharmacy < Health",
      "Rent < null",
    ]);
  });

  it("renames it in every transaction set to it, whatever the case they spell it in", async () => {
    await queryClient.fetchQuery(transactionsQuery(database));
    const shown = () =>
      queryClient
        .getQueryData(transactionsQuery(database).queryKey)!
        .rows.map(({ category }) => category);

    await commit({ kind: "rename", from: "Groceries", to: "Supermarket" });

    const expected = ["Coffee", "Supermarket", "Supermarket", "Pharmacy", "Rent"];
    expect(await storedTransactions()).toEqual(expected);
    // On the transactions page, without reading them all again. Newest first there.
    expect(shown().toSorted()).toEqual(expected.toSorted());
  });

  it("undoes and redoes a rename, in the transactions too", async () => {
    await queryClient.fetchQuery(transactionsQuery(database));
    const shown = () =>
      queryClient
        .getQueryData(transactionsQuery(database).queryKey)!
        .rows.map(({ category }) => category);
    await commit({ kind: "rename", from: "Rent", to: "Housing" });

    await history.undo();
    expect(await storedTransactions()).toContain("Rent");
    await vi.waitFor(() => expect(shown()).toContain("Rent"));

    await history.redo();
    expect(await storedTransactions()).toContain("Housing");
    await vi.waitFor(() => expect(shown()).toContain("Housing"));
  });

  it("lets a name change only its case", async () => {
    await commit({ kind: "rename", from: "Rent", to: "RENT" });

    expect(await stored()).toContain("RENT < null");
  });

  it("refuses another category's name, in whatever case, with nothing to undo", async () => {
    await expect(commit({ kind: "rename", from: "Rent", to: "food" })).rejects.toThrow();

    expect(history.canUndo).toBe(false);
    expect(await stored()).toContain("Rent < null");
  });

  it("tells those listening of the rename, its undo and its redo", async () => {
    const renames: string[] = [];
    const stopListening = onCategoryRenamed(database, (from, to) =>
      renames.push(`${from} → ${to}`),
    );

    await commit({ kind: "rename", from: "Rent", to: "Housing" });
    await history.undo();
    await history.redo();
    await settled();
    stopListening();
    await history.undo();
    await settled();

    expect(renames).toEqual(["Rent → Housing", "Housing → Rent", "Rent → Housing"]);
  });

  it("tells no one of a move", async () => {
    const renames: string[] = [];
    const stopListening = onCategoryRenamed(database, (from, to) =>
      renames.push(`${from} → ${to}`),
    );

    await commit({ kind: "move", name: "Rent", parent: "Food" });
    await history.undo();
    await settled();
    stopListening();

    expect(renames).toEqual([]);
  });
});

describe("the settings' categories", () => {
  it("are read again after a change, its undo and its redo", async () => {
    await read();

    await commit({ kind: "move", name: "Pharmacy", parent: "Food" });
    // The schema deleted Health, which nothing used any more.
    await vi.waitFor(() => expect(cached()).not.toContain("Health < null (0)"));

    await history.undo();
    await vi.waitFor(() => expect(cached()).toContain("Health < null (0)"));
  });
});
