import type { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadDatabase } from "../api/database.ts";
import { deriveKek } from "../lib/kek.ts";
import { EXPORT_KEY, SOURCE_HASH, TOKEN, transactionId } from "../test/fixtures.ts";
import { savedElsewhere, serve } from "../test/storedDatabase.ts";
import { Database, openDatabase } from "./database.ts";
import type { DatabaseHistory, Edit } from "./databaseContext.ts";
import { EditHistory, type Moved } from "./editHistory.ts";
import { compareNewestFirst, LIST_TRANSACTIONS, newestFirst } from "./queries/transactions.ts";
import { createQueryClient } from "./queryClient.ts";
import {
  addTransaction,
  commitTransactions,
  deleteTransactions,
  existing,
  keepTransactionsInSync,
  markTransactions,
  transactionsQuery,
  type NewTransaction,
  type Placement,
  type TransactionMark,
} from "./transactions.ts";

vi.mock("../api/database.ts", () => ({
  downloadDatabase: vi.fn(),
  downloadDatabasePart: vi.fn(),
  replaceDatabase: vi.fn(),
  appendDatabasePart: vi.fn(),
}));
vi.mock("../api/databaseUpdates.ts", () => ({ watchDatabase: vi.fn() }));

/** The day the transactions are on. */
const DAY = "2026-10-05";
/** The day they're added on. */
const TODAY = "2026-10-28";
/** A time on `DAY` (`HH:MM`, UTC), as a timestamp. */
const at = (time: string) => Date.parse(`${DAY}T${time}Z`) / 1000;

let database: Database;
let history: DatabaseHistory;
let queryClient: QueryClient;
let stopSyncing: () => void;
let count = 0;

beforeEach(async () => {
  vi.mocked(downloadDatabase).mockResolvedValue({ success: false, code: "NOT_FOUND" });
  database = await openDatabase({
    username: "alice",
    token: TOKEN,
    kek: await deriveKek(EXPORT_KEY),
  });
  count = 0;
  await database.batch([
    { sql: "INSERT INTO accounts VALUES ('Checking', 'USD', 'Bank', NULL)" },
    { sql: "INSERT INTO sources (hash, remarks) VALUES (?, 'statement.csv')", bind: [SOURCE_HASH] },
  ]);
  queryClient = createQueryClient();
  history = new EditHistory(database);
  stopSyncing = keepTransactionsInSync(queryClient, database, history);
});
afterEach(() => {
  stopSyncing();
  database.close();
});

/** The cells of the transactions' edit undone or redone. */
function cellsOf(moved: Moved<Edit> | null) {
  const about = moved!.step.about;
  if (about.kind !== "transaction") throw new Error(`Not a transaction edit: ${about.kind}`);
  return about.cells;
}

/** Reads the transactions for the page again. */
const read = () => queryClient.fetchQuery({ ...transactionsQuery(database), staleTime: 0 });

/**
 * Stores transactions on `DAY` named `counterparties`, oldest first,
 * numbered from 1, at `timestamp` if given, then reads them for the page.
 */
async function stored(counterparties: string[], timestamp: number | null = null) {
  await database.batch(
    counterparties.map((counterparty, index) => {
      count++;
      return {
        sql: `INSERT INTO transactions (id, source, account_name, currency, amount, counterparty,
          naive_date, timestamp, sort_key)
          VALUES (?, ?, 'Checking', 'USD', -100, ?, ?, ?, ?)`,
        bind: [transactionId(count), SOURCE_HASH, counterparty, DAY, timestamp, index + 1],
      };
    }),
  );
  await read();
}

const cached = () => queryClient.getQueryData(transactionsQuery(database).queryKey)!;
const rowOf = (counterparty: string) =>
  cached().rows.find((row) => row.counterparty === counterparty)!;
const idOf = (counterparty: string) => rowOf(counterparty).id;

/** `DAY`'s transactions as stored, newest first, with their sort keys. */
async function day() {
  const rows = await database.query(
    `SELECT counterparty, sort_key FROM transactions WHERE naive_date = ?
    ORDER BY ${newestFirst("transactions")}`,
    [DAY],
  );
  return rows.map(({ counterparty, sort_key }) => `${String(counterparty)} ${String(sort_key)}`);
}

/** `DAY`'s transactions in the page's copy, as `day` gives them. */
function cachedDay() {
  return existing(cached())
    .filter((row) => row.naive_date === DAY)
    .toSorted(compareNewestFirst)
    .map((row) => `${row.counterparty} ${row.sort_key}`);
}

/** `bytes` as SQLite's hex() gives them. */
const hex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join("");

function add(placement: Placement, transaction: Partial<NewTransaction> = {}) {
  return addTransaction(queryClient, database, history, {
    transaction: {
      naive_date: DAY,
      timestamp: null,
      account_name: "Checking",
      currency: "USD",
      amount: 0,
      counterparty: "New",
      remarks: null,
      ...transaction,
    },
    placement,
    description: "adding a transaction",
    today: TODAY,
  });
}

describe("addTransaction", () => {
  it.each([
    ["newer", ["C 4", "New 3", "B 2", "A 1"]],
    ["older", ["C 4", "B 3", "New 2", "A 1"]],
  ] as const)(
    "adds one beside another, on its %s side, numbering the day again",
    async (side, expected) => {
      await stored(["A", "B", "C"]);

      await add({ kind: "beside", id: idOf("B"), side });

      expect(await day()).toEqual(expected);
      expect(cachedDay()).toEqual(expected);
    },
  );

  it("writes only the numbers that change", async () => {
    await stored(["A", "B", "C"]);
    const batch = vi.spyOn(database, "batch");

    await add({ kind: "beside", id: idOf("C"), side: "newer" });

    const updates = batch.mock.calls[0]![0].filter(({ sql }) => sql.includes("SET sort_key"));
    expect(updates).toEqual([]);
  });

  it("adds one beside a timed one at its time", async () => {
    await stored(["Untimed"]);
    await stored(["Morning"], at("09:00"));

    await add({ kind: "beside", id: idOf("Morning"), side: "newer" }, { timestamp: at("09:00") });

    expect(await day()).toEqual(["New 3", "Morning 2", "Untimed 1"]);
  });

  it("refuses to add one beside another at another time, changing nothing", async () => {
    await stored(["Morning"], at("09:00"));

    await expect(add({ kind: "beside", id: idOf("Morning"), side: "newer" })).rejects.toThrow(
      "A transaction can only be added beside one on its day, at its time",
    );

    expect(await day()).toEqual(["Morning 1"]);
    expect(cached().rows).toHaveLength(1);
    expect(history.canUndo).toBe(false);
  });

  it("adds the newest of those without a time, below those with one", async () => {
    await stored(["Older", "Newer"]);
    await stored(["Evening"], at("18:00"));

    await add({ kind: "newest" });

    expect(await day()).toEqual(["Evening 4", "New 3", "Newer 2", "Older 1"]);
  });

  it("adds the first of its day", async () => {
    await stored([]);

    await add({ kind: "newest" });

    expect(await day()).toEqual(["New 1"]);
  });

  it("stores what it was given, with no category, transfer or duplicate", async () => {
    await stored([]);

    const id = await add(
      { kind: "newest" },
      { counterparty: "-", amount: 0, remarks: null, timestamp: at("10:00") },
    );

    expect(
      await database.query(
        `SELECT id, account_name, currency, amount, counterparty, category, transfer_account,
          duplicate_of, naive_date, timestamp, remarks FROM transactions`,
      ),
    ).toEqual([
      {
        id,
        account_name: "Checking",
        currency: "USD",
        amount: 0,
        counterparty: "-",
        category: null,
        transfer_account: null,
        duplicate_of: null,
        naive_date: DAY,
        timestamp: at("10:00"),
        remarks: null,
      },
    ]);
    expect(cached().rows[0]).toMatchObject({ id, decimals: 2, conversions: {} });
  });

  it("makes the day's source with its first, named for the day and hashed from its name", async () => {
    await stored([]);
    const name = `Spendy2 Web UI - ${TODAY}`;
    const hash = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name)),
    );

    await add({ kind: "newest" });
    await add({ kind: "newest" });

    expect(
      await database.query(
        `SELECT remarks, hex(hash) AS hash,
          (SELECT count(*) FROM transactions WHERE source = hash) AS transactions
        FROM sources WHERE remarks <> 'statement.csv'`,
      ),
    ).toEqual([{ remarks: name, hash: hex(hash), transactions: 2 }]);
  });

  it("is in the page's copy, and to undo, as soon as it's asked to be written", async () => {
    await stored(["A"]);
    let write!: () => void;
    const writing = new Promise<void>((resolve) => (write = resolve));
    const batch = database.batch.bind(database);
    vi.spyOn(database, "batch").mockImplementationOnce(async (statements) => {
      await writing;
      return batch(statements);
    });

    const adding = add({ kind: "newest" });
    await expect.poll(() => cachedDay()).toEqual(["New 2", "A 1"]);
    expect(history.canUndo).toBe(true);
    write();

    expect(await adding).toBe(idOf("New"));
  });

  it("numbers the day with adds still being written", async () => {
    await stored(["A"]);

    await Promise.all([
      add({ kind: "newest" }, { counterparty: "X" }),
      add({ kind: "newest" }, { counterparty: "Y" }),
    ]);

    const keys = (await day()).map((row) => row.split(" ")[1]);
    expect(keys).toEqual(["3", "2", "1"]);
    expect(cachedDay()).toEqual(await day());
  });

  it("takes it out again when it can't be written, and says why", async () => {
    await stored(["A", "B"]);
    vi.spyOn(database, "batch").mockRejectedValueOnce(new Error("disk on fire"));

    await expect(add({ kind: "beside", id: idOf("A"), side: "newer" })).rejects.toThrow(
      "disk on fire",
    );

    expect(cached().removed).toEqual(new Set([cached().rows.length - 1]));
    expect(cachedDay()).toEqual(["B 2", "A 1"]);
    expect(history.canUndo).toBe(false);
  });

  describe("undone and redone", () => {
    it("is taken out on undo, its place and data kept, and put back there on redo", async () => {
      await stored(["A", "B"]);
      const id = await add({ kind: "beside", id: idOf("A"), side: "newer" });
      const position = cached().positions.get(id!)!;

      await history.undo();
      await expect.poll(() => cached().removed).toEqual(new Set([position]));
      expect(cached().rows[position]!.id).toBe(id);
      expect(await day()).toEqual(["B 2", "A 1"]);
      expect(cachedDay()).toEqual(["B 2", "A 1"]);
      await history.redo();

      await expect.poll(() => cached().removed).toEqual(new Set());
      expect(cached().rows[position]!.id).toBe(id);
      expect(await day()).toEqual(["B 3", "New 2", "A 1"]);
      expect(cachedDay()).toEqual(["B 3", "New 2", "A 1"]);
    });

    it("is put back after the rest when redone after they were read again", async () => {
      await stored(["A"]);
      const id = await add({ kind: "newest" });
      await history.undo();
      await expect.poll(() => cachedDay()).toEqual(["A 1"]);
      await queryClient.refetchQueries({ queryKey: transactionsQuery(database).queryKey });
      expect(cached().positions.has(id!)).toBe(false);

      await history.redo();

      await expect.poll(() => cached().rows.at(-1)?.id).toBe(id);
      expect(cached().positions.get(id!)).toBe(cached().rows.length - 1);
      expect(cachedDay()).toEqual(["New 2", "A 1"]);
    });

    it("is the latest undo or redo in the page's copy, once its rows show it", async () => {
      await stored(["A"]);
      const id = await add({ kind: "newest" });
      const position = cached().positions.get(id!)!;

      const undone = await history.undo();

      await expect.poll(() => cached().lastUndoOrRedo).toBe(undone);
      expect(cached().removed.has(position)).toBe(true);
    });

    it("selects every cell of it when redone", async () => {
      await stored([]);
      const id = await add({ kind: "newest" });
      await history.undo();

      const redone = await history.redo();

      expect(
        cellsOf(redone)
          .map(({ field }) => field)
          .sort(),
      ).toEqual(["account_name", "amount", "category", "counterparty", "naive_date", "remarks"]);
      expect(new Set(cellsOf(redone).map((cell) => cell.id))).toEqual(new Set([id]));
    });
  });
});

describe("deleteTransactions", () => {
  function remove(...counterparties: string[]) {
    return deleteTransactions(
      queryClient,
      database,
      history,
      counterparties.map(idOf),
      "deleting transactions",
    );
  }

  /** Marks `copy` as a duplicate of `original`, and reads them again. */
  async function markDuplicate(copy: string, original: string) {
    await database.batch([
      {
        sql: "UPDATE transactions SET duplicate_of = ? WHERE id = ?",
        bind: [idOf(original), idOf(copy)],
      },
    ]);
    await read();
  }

  it("takes them out of the page's copy, and to undo, at once, keeping their places", async () => {
    await stored(["A", "B", "C"]);
    const position = cached().positions.get(idOf("B"))!;

    const deleting = remove("B");

    expect(cachedDay()).toEqual(["C 3", "A 1"]);
    expect(cached().removed).toEqual(new Set([position]));
    expect(cached().rows[position]!.counterparty).toBe("B");
    expect(history.canUndo).toBe(true);
    await deleting;
    expect(await day()).toEqual(["C 3", "A 1"]);
  });

  it("deletes several as one step, which an undo puts back in place and a redo deletes again", async () => {
    await stored(["A", "B", "C", "D"]);
    await remove("B", "C");
    expect(await day()).toEqual(["D 4", "A 1"]);

    const undone = await history.undo();
    await expect.poll(() => cached().lastUndoOrRedo).toBe(undone);
    expect(cachedDay()).toEqual(["D 4", "C 3", "B 2", "A 1"]);
    expect(await day()).toEqual(["D 4", "C 3", "B 2", "A 1"]);

    const redone = await history.redo();
    await expect.poll(() => cached().lastUndoOrRedo).toBe(redone);
    expect(cachedDay()).toEqual(["D 4", "A 1"]);
    expect(await day()).toEqual(["D 4", "A 1"]);
  });

  it("selects every cell of them when undone", async () => {
    await stored(["A", "B"]);
    await remove("A", "B");

    const undone = await history.undo();

    const cells = cellsOf(undone);
    expect(cells).toHaveLength(12);
    for (const id of [idOf("A"), idOf("B")])
      expect(
        cells
          .filter((cell) => cell.id === id)
          .map(({ field }) => field)
          .sort(),
      ).toEqual(["account_name", "amount", "category", "counterparty", "naive_date", "remarks"]);
  });

  it("deletes their conversions with them, which an undo brings back", async () => {
    await stored(["A"]);
    await database.batch([
      { sql: "INSERT INTO conversions VALUES (?, 'EUR', -92)", bind: [idOf("A")] },
    ]);
    await read();

    await remove("A");
    expect(await database.query("SELECT * FROM conversions")).toEqual([]);
    await history.undo();

    await expect.poll(() => cachedDay()).toEqual(["A 1"]);
    expect(rowOf("A").conversions).toEqual({ EUR: { amount: -92, decimals: 2 } });
  });

  it("stops others being duplicates of them, here too, which an undo marks again", async () => {
    await stored(["Original", "Copy"]);
    await markDuplicate("Copy", "Original");

    const deleting = remove("Original");
    expect(rowOf("Copy").duplicate_of).toBeNull();
    await deleting;
    expect(await database.query("SELECT duplicate_of FROM transactions")).toEqual([
      { duplicate_of: null },
    ]);
    await history.undo();

    await expect.poll(() => rowOf("Copy").duplicate_of).toBe(idOf("Original"));
  });

  it("deletes categories only they used, which the menus lose too, and an undo brings back", async () => {
    await stored(["A", "B"]);
    await database.batch([
      { sql: "INSERT INTO categories VALUES ('Coffee', NULL)" },
      { sql: "UPDATE transactions SET category = 'Coffee' WHERE id = ?", bind: [idOf("B")] },
    ]);
    await read();
    const names = () => cached().categories.map(({ name }) => name);
    expect(names()).toEqual(["Coffee"]);

    await remove("B");
    expect(names()).toEqual([]);
    await history.undo();

    await expect.poll(names).toEqual(["Coffee"]);
  });

  it("puts them back, as the database has them, when they can't be deleted, and says why", async () => {
    await stored(["Original", "Copy"]);
    await markDuplicate("Copy", "Original");
    vi.spyOn(database, "batch").mockRejectedValueOnce(new Error("disk on fire"));

    await expect(remove("Original")).rejects.toThrow("disk on fire");

    expect(cachedDay()).toEqual(["Copy 2", "Original 1"]);
    expect(cached().removed).toEqual(new Set());
    expect(rowOf("Copy").duplicate_of).toBe(idOf("Original"));
    expect(history.canUndo).toBe(false);
  });
});

describe("markTransactions", () => {
  /** Makes `copies` duplicates of `original`, marking them (see `markTransactions`). */
  function markDuplicates(copies: string[], original: string) {
    return mark(
      copies.map((copy) => ({ id: idOf(copy), field: "duplicate_of", value: idOf(original) })),
      copies,
    );
  }

  function mark(marks: TransactionMark[], marked: string[]) {
    return markTransactions(queryClient, database, history, {
      marks,
      marked: marked.map(idOf),
      description: "marking transactions",
    });
  }

  /** `Out` in Checking and `In` in Savings, read for the page. */
  async function storedTransfer() {
    await stored(["Out", "In"]);
    await database.batch([
      { sql: "INSERT INTO accounts VALUES ('Savings', 'USD', 'Bank', NULL)" },
      { sql: "UPDATE transactions SET account_name = 'Savings' WHERE id = ?", bind: [idOf("In")] },
    ]);
    await read();
  }

  const transfers = () => [rowOf("Out").transfer_account, rowOf("In").transfer_account];

  it("shows them in the page's copy, and to undo, at once, then stores them", async () => {
    await stored(["Original", "Copy"]);

    const marking = markDuplicates(["Copy"], "Original");

    expect(rowOf("Copy").duplicate_of).toBe(idOf("Original"));
    expect(history.canUndo).toBe(true);
    await marking;
    expect(
      await database.query("SELECT duplicate_of FROM transactions WHERE id = ?", [idOf("Copy")]),
    ).toEqual([{ duplicate_of: idOf("Original") }]);
  });

  it("unmarks them, which an undo marks again", async () => {
    await stored(["Original", "Copy"]);
    await markDuplicates(["Copy"], "Original");

    await mark([{ id: idOf("Copy"), field: "duplicate_of", value: null }], ["Copy"]);

    expect(rowOf("Copy").duplicate_of).toBeNull();
    expect(
      await database.query("SELECT duplicate_of FROM transactions WHERE id = ?", [idOf("Copy")]),
    ).toEqual([{ duplicate_of: null }]);
    const undone = await history.undo();
    await expect.poll(() => cached().lastUndoOrRedo).toBe(undone);
    expect(rowOf("Copy").duplicate_of).toBe(idOf("Original"));
  });

  it("marks both sides of a transfer as one step, which an undo and a redo read again", async () => {
    await storedTransfer();
    await mark(
      [
        { id: idOf("Out"), field: "transfer_account", value: "Savings" },
        { id: idOf("In"), field: "transfer_account", value: "Checking" },
      ],
      ["Out"],
    );
    expect(transfers()).toEqual(["Savings", "Checking"]);

    const undone = await history.undo();
    await expect.poll(() => cached().lastUndoOrRedo).toBe(undone);
    expect(transfers()).toEqual([null, null]);

    const redone = await history.redo();
    await expect.poll(() => cached().lastUndoOrRedo).toBe(redone);
    expect(transfers()).toEqual(["Savings", "Checking"]);
  });

  it("selects every cell of those marked, and only those, when undone", async () => {
    await stored(["Original", "Copy", "Other"]);
    await mark(
      [
        { id: idOf("Copy"), field: "duplicate_of", value: idOf("Original") },
        { id: idOf("Other"), field: "duplicate_of", value: idOf("Original") },
      ],
      ["Copy"],
    );

    const undone = await history.undo();

    const cells = cellsOf(undone);
    expect(new Set(cells.map(({ id }) => id))).toEqual(new Set([idOf("Copy")]));
    expect(cells.map(({ field }) => field).sort()).toEqual([
      "account_name",
      "amount",
      "category",
      "counterparty",
      "naive_date",
      "remarks",
    ]);
    // Though both are read again.
    await expect.poll(() => rowOf("Other").duplicate_of).toBeNull();
  });

  it("puts them back, as the database has them, when they can't be stored, and says why", async () => {
    await stored(["Original", "Copy", "Other"]);
    await database.batch([
      {
        sql: "UPDATE transactions SET duplicate_of = ? WHERE id = ?",
        bind: [idOf("Copy"), idOf("Other")],
      },
    ]);
    await read();
    vi.spyOn(database, "batch").mockRejectedValueOnce(new Error("disk on fire"));

    await expect(markDuplicates(["Copy", "Other"], "Original")).rejects.toThrow("disk on fire");

    expect(rowOf("Copy").duplicate_of).toBeNull();
    expect(rowOf("Other").duplicate_of).toBe(idOf("Copy"));
    expect(history.canUndo).toBe(false);
  });
});

describe("changes saved elsewhere, brought in by a save", () => {
  beforeEach(async () => {
    serve(null);
    await stored(["Café", "Market", "Bakery"]);
    expect(await database.save()).toMatchObject({ success: true });
  });

  /** Saves `sql` elsewhere, then saves a change made here, which brings it in. */
  async function bringIn(sql: string) {
    await savedElsewhere(sql);
    const { rebases } = database;
    await database.batch([{ sql: "INSERT INTO categories VALUES ('Saved here', NULL)" }]);
    expect(await database.save()).toMatchObject({ success: true });
    expect(database.rebases).toBe(rebases + 1);
  }

  const counterparties = () => cached().rows.map((row) => row.counterparty);

  it("replaces a transaction changed there where it is, keeping the rest as they were", async () => {
    const before = cached();
    const id = idOf("Market");

    await bringIn(`UPDATE transactions SET counterparty = 'Market Hall' WHERE id = '${id}'`);

    // Newest first, as they were read.
    await expect.poll(counterparties).toEqual(["Bakery", "Market Hall", "Café"]);
    expect(cached().read).toBe(before.read);
    expect(cached().rows[0]).toBe(before.rows[0]);
    expect(cached().rows[2]).toBe(before.rows[2]);
    expect(cached().arrived).toEqual([]);
  });

  it("removes one deleted there, keeping its place", async () => {
    const position = cached().positions.get(idOf("Market"));

    await bringIn(`DELETE FROM transactions WHERE id = '${idOf("Market")}'`);

    await expect.poll(() => [...cached().removed]).toEqual([position]);
    expect(existing(cached()).map((row) => row.counterparty)).toEqual(["Bakery", "Café"]);
  });

  it("adds one added there after the rest, as arrived", async () => {
    await bringIn(
      `INSERT INTO transactions (id, source, account_name, currency, amount, counterparty, naive_date, sort_key)
        VALUES ('${transactionId(99)}', x'${hex(SOURCE_HASH)}', 'Checking', 'USD', -100, 'Kiosk', '${DAY}', 9)`,
    );

    await expect.poll(counterparties).toEqual(["Bakery", "Market", "Café", "Kiosk"]);
    expect(cached().arrived).toEqual([3]);
    expect(cached().positions.get(transactionId(99))).toBe(3);
  });

  it("reads the categories, accounts and currencies again", async () => {
    await bringIn(
      "INSERT INTO categories VALUES ('From there', NULL); INSERT INTO accounts VALUES ('Savings', 'USD', 'Bank', NULL)",
    );

    await expect.poll(() => cached().categories.map(({ name }) => name)).toContain("From there");
    expect(cached().accounts.map(({ name }) => name)).toContain("Savings");
  });

  it("keeps an edit made here while they were read, though it was read without it", async () => {
    const id = idOf("Market");
    await savedElsewhere(
      `UPDATE transactions SET counterparty = 'Bakery Two' WHERE id = '${idOf("Bakery")}'`,
    );
    await database.batch([{ sql: "INSERT INTO categories VALUES ('Saved here', NULL)" }]);
    // Sent as soon as it's asked for, but answered only once released.
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let sent = false;
    const query = Database.prototype.query;
    const spy = vi.spyOn(Database.prototype, "query").mockImplementation(function (
      this: Database,
      sql,
      bind,
    ) {
      const result = query.call(this, sql, bind);
      if (sql !== LIST_TRANSACTIONS) return result;
      spy.mockRestore();
      sent = true;
      return released.then(() => result);
    });

    await database.save();
    await vi.waitFor(() => expect(sent).toBe(true));
    await commitTransactions(
      queryClient,
      database,
      history,
      [{ id, field: "counterparty", patch: { counterparty: "Mine" } }],
      "counterparty of Market",
    );
    release();

    await expect.poll(counterparties).toEqual(["Bakery Two", "Mine", "Café"]);
    expect(
      await database.query("SELECT counterparty FROM transactions WHERE id = ?", [id]),
    ).toEqual([{ counterparty: "Mine" }]);
  });
});
