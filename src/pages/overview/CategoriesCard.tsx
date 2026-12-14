import { useId, useState } from "react";
import { FaPlay } from "react-icons/fa6";
import { Link } from "react-router";
import { useCurrencyLocales } from "../../lib/currencyLocales.ts";
import { formatMoney } from "../../lib/money.ts";
import { Card, drawnLineClass } from "./Card.tsx";
import type { Overview } from "./loadOverview.ts";
import { categoryColors, UNCATEGORIZED_COLOR } from "./palette.ts";
import { percent, type TopCategorySpending } from "./shape.ts";

const UNCATEGORIZED = "Uncategorized";

/** A row's key: its name, or "" for a null one, as no category can be named "". */
const keyOf = (name: string | null) => name ?? "";

/** Its links' look: a line drawn under them while hovered, as the cash flow's. */
const linkClass = `${drawnLineClass} rounded-sm bg-size-[0%_2px] pb-0.5 hover:bg-size-[100%_2px]`;

/**
 * Spending by top-level category, each opening up into its subcategories.
 * Each one's name links to the transactions spent on it: `onShowSpending` is
 * told which categories (null: none) those are set to, as it's followed.
 */
function CategoriesCard({
  overview,
  onShowSpending,
  className = "",
}: {
  overview: Overview;
  onShowSpending: (shown: ReadonlySet<string | null>) => void;
  className?: string;
}) {
  const { categories, currency, summary, categoriesUnder } = overview;
  const colors = categoryColors(categories);
  const colorOf = (name: string | null) =>
    name === null ? UNCATEGORIZED_COLOR : colors.get(name)!;
  // Uncategorized comes last, but can be the most.
  const most = Math.max(0, ...categories.map(({ spent }) => spent));

  return (
    <Card title="Where it went" className={className}>
      {categories.length === 0 ? (
        <p className="text-ink-muted">Nothing spent in this period.</p>
      ) : (
        <>
          <div aria-hidden className="flex h-4.5 gap-0.75 overflow-hidden rounded-full">
            {categories.map(({ name, spent }) => (
              <span
                key={keyOf(name)}
                style={{ flex: `${spent} 1 0`, backgroundColor: colorOf(name) }}
              />
            ))}
          </div>
          <ul className="flex flex-col">
            {categories.map((category) => (
              <CategoryRow
                key={keyOf(category.name)}
                category={category}
                color={colorOf(category.name)}
                share={percent(category.spent, summary.spent)}
                barWidth={percent(category.spent, most)}
                currency={currency}
                categoriesUnder={categoriesUnder}
                onShow={onShowSpending}
              />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

type CategoryRowProps = {
  category: TopCategorySpending;
  color: string;
  /** Of all spending, in %. */
  share: number;
  /** Relative to the biggest category, in %. */
  barWidth: number;
  currency: string;
  categoriesUnder: Overview["categoriesUnder"];
  /** Shows the spending on `shown` categories (null: none), as a link's followed. */
  onShow: (shown: ReadonlySet<string | null>) => void;
};

function CategoryRow({
  category,
  color,
  share,
  barWidth,
  currency,
  categoriesUnder,
  onShow,
}: CategoryRowProps) {
  const [expanded, setExpanded] = useState(false);
  const locales = useCurrencyLocales();
  const subcategoriesId = useId();
  const { name, spent, subcategories } = category;
  const label = name ?? UNCATEGORIZED;
  const shown = formatMoney(spent, currency, locales, { whole: true });
  const expandable = subcategories.length > 0;
  const toggle = () => setExpanded(!expanded);

  return (
    <li className="border-t border-line">
      <div
        // Clicked anywhere but its link and button, it opens or closes as
        // the button does: the button is there for the keyboard.
        onClick={
          expandable
            ? (event) => {
                if (!(event.target as Element).closest("a, button")) toggle();
              }
            : undefined
        }
        className="flex flex-col gap-2.5 py-3.5"
      >
        <span className="flex w-full items-center gap-2 sm:gap-3">
          {/* The category's colour: a triangle that turns down when open, for
              one with subcategories, otherwise a dot. */}
          {expandable ? (
            <button
              type="button"
              aria-label={`${label} subcategories`}
              aria-expanded={expanded}
              aria-controls={subcategoriesId}
              onClick={toggle}
              className="shrink-0 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-focus"
            >
              <FaPlay
                aria-hidden
                className={`w-2.5 text-xs motion-safe:transition-transform ${
                  expanded ? "rotate-90" : ""
                }`}
                style={{ color }}
              />
            </button>
          ) : (
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: color }}
            />
          )}
          <Link
            to="/transactions"
            // Named for what it shows, not just the category, among the page's links.
            aria-label={`${label}: ${shown}`}
            // Its spending counts every category under it.
            onClick={() => onShow(new Set(name === null ? [null] : categoriesUnder(name)))}
            className={`min-w-0 truncate font-semibold ${linkClass}`}
          >
            {label}
          </Link>
          <span className="ml-auto w-10 shrink-0 text-right sm:w-12 font-mono text-sm text-ink-muted">
            {share}%
          </span>
          <span className="w-20 shrink-0 text-right sm:w-24 font-mono font-medium">{shown}</span>
        </span>
        <Bar width={barWidth} color={color} className="ml-5.5 h-1.5" />
      </div>
      {expanded && (
        <ul id={subcategoriesId} className="flex flex-col gap-2.5 pb-4 pl-5.5">
          {subcategories.map((sub) => {
            const subLabel = sub.name ?? UNCATEGORIZED;
            const subShown = formatMoney(sub.spent, currency, locales, { whole: true });
            return (
              <li
                key={keyOf(sub.name)}
                className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_6rem] items-center gap-3.5 text-sm"
              >
                <Link
                  to="/transactions"
                  aria-label={`${subLabel} in ${label}: ${subShown}`}
                  // Spending on no subcategory is on the category itself, only.
                  onClick={() =>
                    onShow(new Set(sub.name === null ? [name] : categoriesUnder(sub.name)))
                  }
                  className={`justify-self-start ${linkClass}`}
                >
                  {subLabel}
                </Link>
                <Bar
                  width={percent(sub.spent, spent)}
                  color={color}
                  className="h-1 [&>span]:opacity-70"
                />
                <span className="text-right font-mono">{subShown}</span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

function Bar({ width, color, className }: { width: number; color: string; className: string }) {
  return (
    <span aria-hidden className={`block rounded-full bg-field ${className}`}>
      <span
        className="block h-full rounded-full"
        style={{ width: `${width}%`, backgroundColor: color }}
      />
    </span>
  );
}

export default CategoriesCard;
