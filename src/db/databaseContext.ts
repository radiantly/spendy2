import { createContext } from "react";
import type { CategoryChange } from "./categories.ts";
import type { Database, SaveResult } from "./database.ts";
import type { EditHistory } from "./editHistory.ts";
import type { EditedCell } from "./queries/transactions.ts";

/**
 * An edit to transactions: the cells it changed, every transaction it
 * changed (theirs, and others it moved, like a day's numbered again), and
 * what it did, in words.
 */
export type TransactionEdit = {
  kind: "transaction";
  cells: readonly EditedCell[];
  /** By id: read again after an undo or redo of it, which may add or remove them. */
  transactions: readonly string[];
  /** What it did, to follow "Undid" or "Redid": "category of Corner Market: Groceries → Coffee". */
  description: string;
};

/** A change to the categories (see categories.ts), and what it did, in words. */
export type CategoryEdit = {
  kind: "category";
  change: CategoryChange;
  /** What it did, to follow "Undid" or "Redid": "moving Groceries under Food". */
  description: string;
};

/** What an edit was, by the kind of thing it changed. */
export type Edit = TransactionEdit | CategoryEdit;

/** Undo and redo of the edits to the open database. */
export type DatabaseHistory = EditHistory<Edit>;

export type DatabaseState =
  | { status: "loading" }
  | { status: "ready"; database: Database; history: DatabaseHistory }
  | { status: "error"; error: unknown };

export type DatabaseContextValue = {
  state: DatabaseState;
  /**
   * When it began opening, as `performance.now()`: for a loader that waits
   * on it, then on what's read from it, to carry on from where it was.
   */
  openingSince: number;
  /**
   * How many digits the count of transactions had when the database was
   * last opened or saved with the session (see session.ts), for a loader to
   * give the row numbers as much room as the table will. Null if unknown.
   */
  rowNumberDigits: number | null;
  /** Whether the database differs from the version last saved. */
  dirty: boolean;
  saving: boolean;
  /**
   * Uploads the database. Edits made while it runs stay unsaved. Returns
   * null when there's no open database; network failures throw.
   */
  save: () => Promise<SaveResult | null>;
  /**
   * Loads the page again without the browser asking first: any unsaved
   * changes are thrown away, on purpose.
   */
  reloadDiscardingChanges: () => void;
};

export const DatabaseContext = createContext<DatabaseContextValue | null>(null);
