import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { onCategoryRenamed } from "../../db/categories.ts";
import { useOpenDatabase } from "../../db/useDatabase.ts";
import { today, type PeriodChoice } from "../../lib/period.ts";
import { startingChoiceQuery } from "../overview/loadOverview.ts";
import { DEFAULT_VIEW, withCategoryRenamed, type TransactionsView } from "../transactions/view.ts";
import { SharedViewContext } from "./sharedView.ts";

/**
 * Shares what the database's pages show between them (see SharedView). It
 * starts once the period they start on is known (see `startingChoiceQuery`),
 * the transactions otherwise as they're sorted and filtered by default. That
 * period stays, whatever transactions come in after. Lost with the open
 * database, so at logout.
 */
function SharedViewProvider({ children }: { children: ReactNode }) {
  const { database } = useOpenDatabase();
  const [transactionsView, setTransactionsView] = useState<TransactionsView | null>(null);
  // Only read until the view starts, not again after each change.
  const { data: starting, isError } = useQuery({
    ...startingChoiceQuery(database, today()),
    enabled: transactionsView === null,
  });
  // Without it, on all of them: whatever kept it from being read, the pages
  // say so as they read theirs.
  const startOn = isError ? ({ kind: "all" } as const) : starting;
  if (transactionsView === null && startOn !== undefined)
    setTransactionsView({ ...DEFAULT_VIEW, dates: startOn });

  // A category the transactions are filtered by follows a rename (e.g. from
  // the settings), so its transactions stay hidden.
  useEffect(
    () =>
      onCategoryRenamed(database, (from, to) =>
        setTransactionsView((view) => view && withCategoryRenamed(view, from, to)),
      ),
    [database],
  );

  const setPeriod = (period: PeriodChoice) =>
    setTransactionsView((view) => view && { ...view, dates: period });

  return (
    <SharedViewContext
      value={{
        period: transactionsView?.dates ?? null,
        setPeriod,
        transactionsView,
        setTransactionsView,
      }}
    >
      {children}
    </SharedViewContext>
  );
}

export default SharedViewProvider;
