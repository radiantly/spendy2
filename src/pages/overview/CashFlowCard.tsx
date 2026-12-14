import { Link } from "react-router";
import { useCurrencyLocales } from "../../lib/currencyLocales.ts";
import { formatMoney } from "../../lib/money.ts";
import type { Flow } from "../transactions/view.ts";
import { drawnLineClass } from "./Card.tsx";
import type { Overview } from "./loadOverview.ts";
import { percent } from "./shape.ts";

/** The card's shape and colours (its skeleton's too, see OverviewSkeleton). */
export const CASH_FLOW_CARD_CLASS = "flex flex-col gap-4.5 rounded-[28px] bg-violet p-6 text-white";

/**
 * Money in against money out over the period. Each links to the
 * transactions behind it: `onShowFlow` is told which, as the link's followed.
 */
function CashFlowCard({
  overview,
  onShowFlow,
  className = "",
}: {
  overview: Overview;
  onShowFlow: (flow: Exclude<Flow, "all">) => void;
  className?: string;
}) {
  const { currency, summary } = overview;
  const locales = useCurrencyLocales();
  const { income, spent } = summary;
  const share = percent(spent, income);
  const net = income - spent;

  return (
    <section aria-label="Cash flow" className={`${CASH_FLOW_CARD_CLASS} ${className}`}>
      <dl className="grid grid-cols-2 gap-3">
        {(
          [
            ["Money in", income, "in"],
            ["Money out", spent, "out"],
          ] as const
        ).map(([label, amount, flow]) => {
          const shown = formatMoney(amount, currency, locales, { whole: true });
          return (
            <div key={label} className="flex flex-col gap-1">
              <dt className="text-sm text-white/85">{label}</dt>
              <dd className="font-display text-[2rem] font-bold tracking-tight">
                <Link
                  to="/transactions"
                  // Named for what it shows, not just the amount, among the page's links.
                  aria-label={`${label}: ${shown}`}
                  onClick={() => onShowFlow(flow)}
                  className={`${drawnLineClass} bg-size-[0%_3px] pb-[7px] hover:bg-size-[100%_3px]`}
                >
                  {shown}
                </Link>
              </dd>
            </div>
          );
        })}
      </dl>
      <div aria-hidden className="h-2.5 overflow-hidden rounded-full bg-white/25">
        <div
          className="h-full rounded-full bg-white"
          style={{ width: `${Math.min(100, share)}%` }}
        />
      </div>
      <p className="text-sm leading-relaxed text-white/90">
        {income > 0 ? `You spent ${share}% of what came in. ` : "Nothing came in. "}
        <strong>{formatMoney(net, currency, locales, { whole: true, sign: "both" })}</strong> net.
      </p>
    </section>
  );
}

export default CashFlowCard;
