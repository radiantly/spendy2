import { useEffect, useState, type ReactNode } from "react";
import { keepPreviousData, usePrefetchQuery, useQuery } from "@tanstack/react-query";
import { useOpenDatabase } from "../../db/useDatabase.ts";
import { useRatesProgress } from "../../lib/rates/load.ts";
import AccountsCard from "./AccountsCard.tsx";
import { Eyebrow } from "./Card.tsx";
import CustomRangeInputs from "./CustomRangeInputs.tsx";
import CashFlowCard from "./CashFlowCard.tsx";
import CategoriesCard from "./CategoriesCard.tsx";
import IncomeSpendingCard from "./IncomeSpendingCard.tsx";
import {
  CARD_ORDER,
  COLUMN_CLASS,
  COLUMNS_CLASS,
  PAGE_CLASS,
  PAGE_HEADER_CLASS,
} from "./layout.ts";
import OverviewSkeleton from "./OverviewSkeleton.tsx";
import { overviewCurrency, overviewQuery } from "./loadOverview.ts";
import { formatDay, localDate, today, type PeriodChoice } from "../../lib/period.ts";
import { useSharedView } from "../shell/sharedView.ts";
import {
  flowView,
  foreignSpendsView,
  spendingView,
  uncategorizedView,
  type TransactionsView,
} from "../transactions/view.ts";
import PeriodPicker from "./PeriodPicker.tsx";
import RecentCard from "./RecentCard.tsx";
import SpentCard from "./SpentCard.tsx";
import TransactionsOverviewCard from "./TransactionsOverviewCard.tsx";

const headingClass = "font-display text-[1.625rem] font-bold tracking-tight";
/** As tall as a custom range's underlined dates, so switching doesn't move the page. */
const headingUnderlineClass = "border-b-3 border-transparent";

const loading = <OverviewSkeleton message="Loading overview…" />;

/**
 * `children` coming in over the skeleton they take the place of: they fade
 * in as it fades out, then it's gone. Under reduced motion, at once.
 */
function FromSkeleton({ children }: { children: ReactNode }) {
  const [faded, setFaded] = useState(false);
  return (
    // Both in the one cell, the skeleton over what comes in.
    <div className="grid w-full *:[grid-area:1/1]">
      <div className="animate-fade-in motion-reduce:animate-none">{children}</div>
      {!faded && (
        <div
          // What it waited for is here: screen readers hear that, not its status.
          aria-hidden
          className="pointer-events-none animate-fade-out motion-reduce:hidden"
          // Its own fade, not the shimmer inside it.
          onAnimationEnd={(event) => event.target === event.currentTarget && setFaded(true)}
        >
          {loading}
        </div>
      )}
    </div>
  );
}

/**
 * The overview of the period the database's pages share (see SharedView):
 * picking another here filters the transactions' dates to it too. Its
 * figures link to the transactions behind them (see `flowView`).
 */
function OverviewPage() {
  const { period, setPeriod, setTransactionsView } = useSharedView();
  if (period === null) return loading;
  return <Overview choice={period} onChoiceChange={setPeriod} onShowView={setTransactionsView} />;
}

function Overview({
  choice,
  onChoiceChange: setChoice,
  onShowView,
}: {
  choice: PeriodChoice;
  onChoiceChange: (choice: PeriodChoice) => void;
  /** Shows the transactions as `view` has them, as a link to them is followed. */
  onShowView: (view: TransactionsView) => void;
}) {
  const { database } = useOpenDatabase();
  // Whether the skeleton showed, for the overview to come in over it.
  const [skeletonShown, setSkeletonShown] = useState(false);
  // Null: the most used.
  const [currency, setCurrency] = useState<string | null>(null);
  const query = overviewQuery(database, choice, currency, today());
  // Started while rendering, so it loads while the page is hidden too: its
  // effects, where useQuery would start it, only run once it's shown.
  usePrefetchQuery(query);
  // The last overview stays up until the one for a new period or currency,
  // or a newer version of the database, is ready.
  const {
    data: overview,
    isPending,
    isError,
    isFetching,
    isPlaceholderData,
    refetch,
  } = useQuery({
    ...query,
    placeholderData: keepPreviousData,
  });
  // The rates it could count transactions through are loaded once it's
  // shown, and it's read again with them once they all are, or as many as
  // will be: it never waits for them, and stays as it is if none come. Only
  // the overview of what's picked, read and not being read again, is
  // compared: one kept up from before is another's, and one being read
  // gets whichever rates have loaded by then.
  const ratesNow = useRatesProgress(overview?.rateChunks ?? []);
  const readWithFewerRates =
    overview != null &&
    !isPlaceholderData &&
    !isFetching &&
    ratesNow !== null &&
    ratesNow !== overview.ratesRead;
  useEffect(() => {
    if (readWithFewerRates) void refetch();
  }, [readWithFewerRates, refetch]);

  if (isPending) {
    if (!skeletonShown) setSkeletonShown(true);
    return loading;
  }
  const shown = (content: ReactNode) =>
    skeletonShown ? <FromSkeleton>{content}</FromSkeleton> : content;

  if (isError)
    return shown(
      <p role="alert" className="m-auto text-ink">
        Couldn't load the overview.
      </p>,
    );

  if (overview === null)
    return shown(<p className="m-auto text-ink-muted">No transactions yet.</p>);
  // Shown as picked straight away, while its overview loads.
  const pickedCurrency = overviewCurrency(currency, overview.currencies) ?? overview.currency;

  return shown(
    <div className={PAGE_CLASS}>
      <div className={PAGE_HEADER_CLASS}>
        <div className="flex flex-col gap-1">
          <Eyebrow className="text-ink-muted">Showing</Eyebrow>
          {/* A custom range's dates are edited where they're shown. */}
          <h1
            className={
              choice.kind === "custom" ? "sr-only" : `${headingClass} ${headingUnderlineClass}`
            }
          >
            {overview.period.span}
          </h1>
          {choice.kind === "custom" && (
            <CustomRangeInputs
              range={choice}
              onChange={(range) => setChoice({ kind: "custom", ...range })}
              className={headingClass}
            />
          )}
        </div>
        <PeriodPicker choice={choice} current={overview.period} onChange={setChoice} />
      </div>

      <div className={COLUMNS_CLASS}>
        <div className={COLUMN_CLASS}>
          <SpentCard
            overview={overview}
            pickedCurrency={pickedCurrency}
            onCurrencyChange={setCurrency}
            className={CARD_ORDER.spent}
          />
          <CategoriesCard
            overview={overview}
            onShowSpending={(shown) =>
              onShowView(spendingView(shown, choice, overview.currency, overview.categoryNames))
            }
            className={CARD_ORDER.categories}
          />
          <RecentCard overview={overview} className={CARD_ORDER.recent} />
        </div>
        <div className={COLUMN_CLASS}>
          <CashFlowCard
            overview={overview}
            // In the currency its figures are in.
            onShowFlow={(flow) => onShowView(flowView(flow, choice, overview.currency))}
            className={CARD_ORDER.cashFlow}
          />
          <IncomeSpendingCard overview={overview} className={CARD_ORDER.incomeSpending} />
          <AccountsCard overview={overview} className={CARD_ORDER.accounts} />
          <TransactionsOverviewCard
            overview={overview}
            onShowUncategorized={() =>
              onShowView(uncategorizedView(choice, overview.currency, overview.categoryNames))
            }
            onShowForeignSpends={() =>
              onShowView(foreignSpendsView(choice, overview.currency, overview.accounts))
            }
            className={CARD_ORDER.transactions}
          />
        </div>
      </div>

      <p className="pt-2 font-mono text-xs text-ink-muted">
        {[
          "Decrypted locally",
          overview.lastImport !== null &&
            `last import ${formatDay(localDate(new Date(overview.lastImport * 1000)))}`,
          `amounts in ${overview.currency}, converted where noted`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>,
  );
}

export default OverviewPage;
