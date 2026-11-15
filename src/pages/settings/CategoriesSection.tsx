import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { categoriesQuery, commitCategoryChange, type CategoryChange } from "../../db/categories.ts";
import type { Database } from "../../db/database.ts";
import type { DatabaseHistory } from "../../db/databaseContext.ts";
import { useDatabase } from "../../db/useDatabase.ts";
import CategoryTree from "./CategoryTree.tsx";
import { SETTINGS_TOASTER } from "./toaster.ts";

/**
 * The settings' categories: which is under which, and their names. Each
 * change is made at once, as an edit to undo, and saved with the rest.
 */
function CategoriesSection() {
  const { state } = useDatabase();

  if (state.status === "loading") return <Note>Opening your database…</Note>;
  if (state.status === "error") return <Note>Your database couldn't be opened.</Note>;
  return <DatabaseCategories database={state.database} history={state.history} />;
}

function Note({ children }: { children: string }) {
  return (
    <p role="status" className="text-sm text-ink-muted">
      {children}
    </p>
  );
}

function DatabaseCategories({
  database,
  history,
}: {
  database: Database;
  history: DatabaseHistory;
}) {
  const queryClient = useQueryClient();
  const { data: categories, isError } = useQuery(categoriesQuery(database));

  if (isError) return <Note>Your categories couldn't be read.</Note>;
  if (!categories) return <Note>Reading your categories…</Note>;
  if (categories.length === 0)
    return <Note>No categories yet: set one on a transaction to add it.</Note>;

  function change(made: CategoryChange) {
    // The tree only asks for what can be made: one refused anyway (say, a
    // name taken on another device a moment before) is put back as it was.
    commitCategoryChange(queryClient, database, history, made).catch((error: unknown) =>
      toast.error(
        `Couldn't make that change: ${error instanceof Error ? error.message : String(error)}`,
        { toasterId: SETTINGS_TOASTER },
      ),
    );
  }

  return <CategoryTree categories={categories} onChange={change} />;
}

export default CategoriesSection;
