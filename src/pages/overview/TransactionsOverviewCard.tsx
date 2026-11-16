import { Link } from "react-router";
import { Card, drawnLineClass } from "./Card.tsx";
import type { Overview } from "./loadOverview.ts";

type Count = {
  count: number;
  label: string;
  color: string;
  /** Shows the transactions counted, as its link's followed. None: it isn't a link. */
  onShow?: () => void;
};

/**
 * The period's transactions at a glance: how many have no category, or when
 * none do, how many there are; and how many spend money in other currencies.
 * Those uncategorized and those spends link to the transactions counted:
 * `onShowUncategorized` and `onShowForeignSpends` are told, as one's followed.
 */
function TransactionsOverviewCard({
  overview,
  onShowUncategorized,
  onShowForeignSpends,
  className = "",
}: {
  overview: Overview;
  onShowUncategorized: () => void;
  onShowForeignSpends: () => void;
  className?: string;
}) {
  const { transactions, uncategorized, foreign_currency_spends } = overview.summary;
  const counts: Count[] = [
    uncategorized > 0
      ? {
          count: uncategorized,
          label: "uncategorized",
          color: "text-danger",
          onShow: onShowUncategorized,
        }
      : {
          count: transactions,
          label: transactions === 1 ? "transaction" : "transactions",
          color: "",
        },
    {
      count: foreign_currency_spends,
      label: "foreign spends",
      color: "",
      // Nothing to show without any.
      onShow: foreign_currency_spends > 0 ? onShowForeignSpends : undefined,
    },
  ];

  return (
    <Card title="At a glance" className={className}>
      <dl className="grid grid-cols-2 gap-3">
        {counts.map(({ count, label, color, onShow }) => {
          const shown = count.toLocaleString("en-US");
          return (
            <div key={label} className="flex flex-col-reverse justify-end gap-1">
              <dt className="text-sm text-ink-muted">
                {onShow === undefined ? (
                  label
                ) : (
                  <Link
                    to="/transactions"
                    // Named for what it shows, with how many, among the page's links.
                    aria-label={`${shown} ${label}`}
                    onClick={onShow}
                    className={`${drawnLineClass} rounded-sm bg-size-[0%_2px] pb-0.5 font-semibold hover:bg-size-[100%_2px]`}
                  >
                    {label} →
                  </Link>
                )}
              </dt>
              <dd className={`font-display text-[2rem] font-bold ${color}`}>{shown}</dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}

export default TransactionsOverviewCard;
