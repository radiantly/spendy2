import { createContext, useContext } from "react";
import type { PeriodChoice } from "../../lib/period.ts";
import type { TransactionsView } from "../transactions/view.ts";

/**
 * What the database's pages show, shared between them (see
 * SharedViewProvider): the period the overview shows is the one the
 * transactions' dates are filtered to, and the other way round.
 */
export type SharedView = {
  /** Null until the period they start on is known. */
  period: PeriodChoice | null;
  setPeriod: (period: PeriodChoice) => void;
  /** How the transactions are sorted and filtered, its `dates` being `period`. Null with it. */
  transactionsView: TransactionsView | null;
  setTransactionsView: (view: TransactionsView) => void;
};

export const SharedViewContext = createContext<SharedView | null>(null);

export function useSharedView(): SharedView {
  const shared = useContext(SharedViewContext);
  if (!shared) throw new Error("useSharedView must be used inside <SharedViewProvider>");
  return shared;
}
