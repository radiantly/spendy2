import { Link } from "react-router";
import { formatMoney } from "../../lib/money.ts";
import type { Flow } from "../transactions/view.ts";
import type { Overview } from "./loadOverview.ts";
import { percent } from "./shape.ts";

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
  const { income, spent } = summary;
  const share = percent(spent, income);
  const net = income - spent;

  return (
    <section
      aria-label="Cash flow"
      className={`flex flex-col gap-4.5 rounded-[28px] bg-violet p-6 text-white ${className}`}
    >
      <dl className="grid grid-cols-2 gap-3">
        {(
          [
            ["Money in", income, "in"],
            ["Money out", spent, "out"],
          ] as const
        ).map(([label, amount, flow]) => {
          const shown = formatMoney(amount, currency, { whole: true });
          return (
            <div key={label} className="flex flex-col gap-1">
              <dt className="text-sm text-white/85">{label}</dt>
              <dd className="font-display text-[2rem] font-bold tracking-tight">
                {/* Its line drawn in on hover is in its padding below the
                    text: inline, that doesn't make the card taller. It grows
                    from the left, and shrinks away to the right: only its
                    width animates, so where it's held changes at once. */}
                <Link
                  to="/transactions"
                  // Named for what it shows, not just the amount, among the page's links.
                  aria-label={`${label}: ${shown}`}
                  onClick={() => onShowFlow(flow)}
                  className="bg-[linear-gradient(currentColor,currentColor)] bg-size-[0%_3px] bg-right-bottom bg-no-repeat pb-[7px] outline-none transition-[background-size] duration-200 ease-out hover:bg-size-[100%_3px] hover:bg-left-bottom focus-visible:ring-3 focus-visible:ring-focus motion-reduce:transition-none"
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
        <strong>{formatMoney(net, currency, { whole: true, sign: "both" })}</strong> net.
      </p>
    </section>
  );
}

export default CashFlowCard;
