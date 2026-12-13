import { useId, type ReactNode } from "react";

/** Small uppercase label, e.g. "TOP CATEGORIES". */
export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span className={`font-mono text-xs font-medium tracking-[0.14em] uppercase ${className}`}>
      {children}
    </span>
  );
}

type CardProps = {
  title: string;
  /** Next to the title, e.g. a link or a count. */
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
};

/** A card on the page's surface colour, as `Card` is (and its skeleton, see OverviewSkeleton). */
export const CARD_CLASS =
  "flex min-w-0 flex-col gap-5 rounded-[28px] border border-line bg-surface p-6 lg:p-7";

/** A titled section of the overview on the page's surface colour. */
export function Card({ title, aside, className = "", children }: CardProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={`${CARD_CLASS} ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id={titleId} className="font-display text-2xl font-bold tracking-tight">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * A link's line drawn in on hover, under its text. It's a background in its
 * padding below the text: inline, that doesn't make the line taller. It
 * grows from the left, and shrinks away to the right: only its width
 * animates, so where it's held changes at once. Give it the line's size,
 * hidden (`bg-size-[0%_…]`) and hovered (`hover:bg-size-[100%_…]`), and the
 * padding it's drawn in.
 */
export const drawnLineClass =
  "bg-[linear-gradient(currentColor,currentColor)] bg-right-bottom bg-no-repeat outline-none transition-[background-size] duration-200 ease-out hover:bg-left-bottom focus-visible:ring-3 focus-visible:ring-focus motion-reduce:transition-none";

/** A link styled to sit in a card. */
export const cardLinkClass =
  "text-sm font-semibold underline underline-offset-4 outline-none hover:text-ink-muted focus-visible:ring-3 focus-visible:ring-focus rounded-sm";
