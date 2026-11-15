/**
 * The categories as the settings show and change them: each with its
 * parent and count of transactions, moved under another or renamed, each
 * change an edit of its own to undo.
 */
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { Database } from "./database.ts";
import type { CategoryEdit, DatabaseHistory, Edit } from "./databaseContext.ts";
import type { Moved } from "./editHistory.ts";
import { sameNocase } from "./nocase.ts";
import {
  LIST_CATEGORY_COUNTS,
  MOVE_CATEGORY,
  RENAME_CATEGORY,
  type CategoryCount,
} from "./queries/categories.ts";
import { databaseKey } from "./queryClient.ts";
import { ClosedError } from "./rpc.ts";
import { refreshCategories, renameCategoryInTransactions } from "./transactions.ts";

/**
 * A change to the categories: `name` put under `parent` (null: at the top
 * level), or a category renamed `from` one name `to` another. Names are as
 * the categories table spells them.
 */
export type CategoryChange =
  | { kind: "move"; name: string; parent: string | null }
  | { kind: "rename"; from: string; to: string };

/**
 * `database`'s categories, each with its parent and count, read again after
 * every write (see `refreshAfterWrites`).
 */
export function categoriesQuery(database: Database) {
  return queryOptions({
    queryKey: [...databaseKey(database), "categories"],
    // The query's columns match the type, and the schema guarantees their types.
    queryFn: async () => (await database.query(LIST_CATEGORY_COUNTS)) as CategoryCount[],
  });
}

/** What follows "Undid" or "Redid": "moving Groceries under Food". */
export function describeCategoryChange(change: CategoryChange) {
  if (change.kind === "rename") return `renaming ${change.from} to ${change.to}`;
  return change.parent === null
    ? `moving ${change.name} to the top level`
    : `moving ${change.name} under ${change.parent}`;
}

/**
 * `categories` as `change` leaves them. A parent a move leaves unused is
 * still there: the schema deletes it, and the categories are read again.
 */
function changed(categories: readonly CategoryCount[], change: CategoryChange): CategoryCount[] {
  if (change.kind === "move")
    return categories.map((category) =>
      sameNocase(category.name, change.name) ? { ...category, parent: change.parent } : category,
    );
  const { from, to } = change;
  return categories.map((category) => ({
    ...category,
    name: sameNocase(category.name, from) ? to : category.name,
    parent: category.parent !== null && sameNocase(category.parent, from) ? to : category.parent,
  }));
}

/** The change an undo of `change` makes. */
function undoneBy(change: CategoryChange): CategoryChange | null {
  // What a move undoes changes no transaction, nor any name.
  return change.kind === "rename" ? { kind: "rename", from: change.to, to: change.from } : null;
}

type RenameListener = (from: string, to: string) => void;

/** Who's told of each category renamed, in each open database. */
const renameListeners = new WeakMap<Database, Set<RenameListener>>();

/**
 * Calls `listener` whenever a category is renamed in `database` here, by an
 * edit, or by undoing or redoing one, until the returned function is
 * called. Not for renames brought in from elsewhere: those can't be told
 * apart from a category deleted and another added.
 */
export function onCategoryRenamed(database: Database, listener: RenameListener) {
  const listeners = renameListeners.get(database) ?? new Set();
  renameListeners.set(database, listeners);
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Brings what else shows the categories up to date with `change`, made in
 * the database: the transactions page's rows and menus, and those told of
 * renames.
 */
async function followed(queryClient: QueryClient, database: Database, change: CategoryChange) {
  if (change.kind === "rename") {
    renameCategoryInTransactions(queryClient, database, change.from, change.to);
    for (const listener of renameListeners.get(database) ?? []) listener(change.from, change.to);
  }
  await refreshCategories(queryClient, database);
}

/**
 * Shows `change` straight away, then makes it in the database, as one step
 * to undo, and brings what else shows the categories up to date. If it
 * can't be made (a name another category has, say), the categories are read
 * again, there's nothing to undo, and this rejects with why.
 */
export async function commitCategoryChange(
  queryClient: QueryClient,
  database: Database,
  history: DatabaseHistory,
  change: CategoryChange,
) {
  const query = categoriesQuery(database);
  const statement =
    change.kind === "move"
      ? { sql: MOVE_CATEGORY, bind: [change.parent, change.name] }
      : { sql: RENAME_CATEGORY, bind: [change.to, change.from] };
  const edit: CategoryEdit = {
    kind: "category",
    change,
    description: describeCategoryChange(change),
  };

  queryClient.setQueryData(query.queryKey, (current) => current && changed(current, change));
  try {
    try {
      // Asked for before anything awaits, as `commitTransactions` does.
      const written = database.batch([statement]);
      history.record({ changes: written, about: edit });
      await written;
    } catch (error) {
      if (error instanceof ClosedError) throw error;
      await queryClient.invalidateQueries({ queryKey: query.queryKey });
      throw error;
    }
    await followed(queryClient, database, change);
  } catch (error) {
    // The database closed (e.g. on logging out), and the page with it.
    if (error instanceof ClosedError) return;
    throw error;
  }
}

/** Whether `moved` undid or redid a change to the categories. */
const isCategoryMove = (moved: Moved<Edit>): moved is Moved<CategoryEdit> =>
  moved.step.about.kind === "category";

/**
 * Brings what else shows the categories up to date with every undo and redo
 * of a change to them in `history`, as `commitCategoryChange` does for the
 * change itself, until the returned function is called. The settings' own
 * read of them is read again after it, as after every write.
 */
export function keepCategoriesInSync(
  queryClient: QueryClient,
  database: Database,
  history: DatabaseHistory,
) {
  return history.subscribe(() => {
    const moved = history.latest;
    if (moved === null || !isCategoryMove(moved)) return;
    const { change } = moved.step.about;
    // Failed, it changed nothing, but the menus are read again all the same.
    const made =
      moved.error !== undefined ? null : moved.direction === "redo" ? change : undoneBy(change);
    const following =
      made === null
        ? refreshCategories(queryClient, database)
        : followed(queryClient, database, made);
    following.catch((error: unknown) => {
      // The database closed (e.g. on logging out).
      if (!(error instanceof ClosedError)) throw error;
    });
  });
}
