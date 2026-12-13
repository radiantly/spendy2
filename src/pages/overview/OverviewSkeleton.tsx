import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CASH_FLOW_CARD_CLASS } from "./CashFlowCard.tsx";
import { CARD_CLASS } from "./Card.tsx";
import {
  CARD_ORDER,
  COLUMN_CLASS,
  COLUMNS_CLASS,
  PAGE_CLASS,
  PAGE_HEADER_CLASS,
} from "./layout.ts";
import { SPENT_CARD_CLASS } from "./SpentCard.tsx";

/** How long the shimmer takes to cross the skeleton (see `--animate-shimmer` in index.css). */
const SHIMMER_MS = 2000;

/** The card a placeholder is on: its colour, and the highlight that reads on it. */
type Tone = "surface" | "lime" | "violet";

const TONES: Record<Tone, string> = {
  surface: "bg-field [--shimmer:rgb(255_255_255/0.7)] dark:[--shimmer:rgb(255_255_255/0.06)]",
  // The card's own colour: white greys the darkened lime out.
  lime: "bg-ink-on-lime/10 [--shimmer:var(--color-lime)]",
  violet: "bg-white/20 [--shimmer:rgb(255_255_255/0.25)]",
};

/**
 * A placeholder for something still to come: a block in the card's tone,
 * with a highlight racing across it. The highlight is one band crossing the
 * whole skeleton, so every placeholder shows its slice of the same band as
 * it passes: each moves its own copy of the band across the skeleton's
 * width, from as far left of it as it is from the skeleton's left edge
 * (`--bone-left`, see OverviewSkeleton), and clips it to itself. Moved by a
 * transform, it isn't drawn again as it goes. Under reduced motion, it's
 * still.
 */
function Bone({
  tone = "surface",
  round = "rounded-md",
  className = "",
  style,
}: {
  tone?: Tone;
  /** Its corners' rounding, a Tailwind class. */
  round?: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      data-bone
      style={style}
      className={`relative block overflow-hidden after:absolute after:inset-y-0 after:left-0 after:w-(--band) after:animate-shimmer after:bg-linear-to-r after:from-transparent after:via-(--shimmer) after:to-transparent after:[animation-delay:var(--shimmer-delay)] motion-reduce:after:hidden ${round} ${TONES[tone]} ${className}`}
    />
  );
}

/** A surface card's shell, with a placeholder for its title. */
function SkeletonCard({
  className,
  titleWidth,
  children,
}: {
  className: string;
  titleWidth: string;
  children: ReactNode;
}) {
  return (
    <div className={`${CARD_CLASS} ${className}`}>
      <Bone className={`h-7 ${titleWidth}`} />
      {children}
    </div>
  );
}

/**
 * Rows of a list, `gap` apart: a line, and a shorter one under it, with a
 * figure at the end; with `leading`, a round mark before them.
 */
function ListRows({ count, gap, leading }: { count: number; gap: string; leading?: boolean }) {
  return (
    <div className={`flex flex-col ${gap}`}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          {leading && <Bone round="rounded-full" className="size-9 shrink-0" />}
          <div className="flex grow flex-col gap-2.5">
            <Bone className="h-4 w-2/5" />
            <Bone className="h-3 w-1/4" />
          </div>
          <Bone className="h-4 w-16 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/** Rows of the categories' list: a name and a figure, over a bar of its share. */
function CategoryRows({ count }: { count: number }) {
  return (
    <div className="flex flex-col">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex flex-col gap-4 border-t border-line py-4.5">
          <div className="flex justify-between gap-3">
            <Bone className="h-4 w-28" />
            <Bone className="h-4 w-14" />
          </div>
          <Bone round="rounded-full" className="h-1.5 w-full" />
        </div>
      ))}
    </div>
  );
}

/** Heights of the income and spending bars, as fractions of the chart's. */
const BARS = [0.35, 0.25, 0.5, 0.3, 0.6, 0.45, 0.8, 0.55, 0.7, 0.4, 0.9, 0.6, 1, 0.65, 0.75, 0.5];

/**
 * The overview's cards, laid out as the page lays them out, in their own
 * colours, with placeholders roughly where their figures go: shown while
 * the database opens and the overview's read (see OverviewPage), so the
 * cards come in where they were. Screen readers hear `message` instead.
 *
 * Each mount carries the shimmer on from where it was, by the page's clock,
 * so it doesn't jump as the shell's skeleton gives way to the page's.
 */
function OverviewSkeleton({ message }: { message: string }) {
  const [shimmerDelay] = useState(() => -(performance.now() % SHIMMER_MS));
  const skeletonRef = useRef<HTMLDivElement>(null);
  // Where each placeholder is across the skeleton, for its slice of the band
  // (see Bone): set here, before it's drawn, and as the skeleton's width
  // changes the layout. React never sets these, so they don't fight.
  useLayoutEffect(() => {
    const skeleton = skeletonRef.current!;
    const place = () => {
      const { left, width } = skeleton.getBoundingClientRect();
      skeleton.style.setProperty("--sweep-width", `${width}px`);
      for (const bone of skeleton.querySelectorAll<HTMLElement>("[data-bone]"))
        bone.style.setProperty("--bone-left", `${bone.getBoundingClientRect().left - left}px`);
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(skeleton);
    return () => resized.disconnect();
  }, []);
  return (
    <>
      <p role="status" className="sr-only">
        {message}
      </p>
      <div
        ref={skeletonRef}
        aria-hidden
        className={`${PAGE_CLASS} [--band:20rem]`}
        style={{ "--shimmer-delay": `${shimmerDelay}ms` } as CSSProperties}
      >
        <div className={PAGE_HEADER_CLASS}>
          <div className="flex flex-col gap-3 py-1">
            <Bone className="h-3 w-20" />
            <Bone className="h-7.5 w-52" />
          </div>
          <Bone round="rounded-full" className="h-11.5 w-full max-w-[43rem]" />
        </div>
        <div className={COLUMNS_CLASS}>
          <div className={COLUMN_CLASS}>
            <div className={`${SPENT_CARD_CLASS} ${CARD_ORDER.spent}`}>
              <div className="flex justify-between gap-6">
                <div className="flex flex-col gap-4">
                  <Bone tone="lime" className="h-3 w-36" />
                  <Bone tone="lime" round="rounded-xl" className="h-16 w-60" />
                  <Bone tone="lime" round="rounded-full" className="h-8 w-48" />
                </div>
                <div className="hidden flex-col items-end gap-3 sm:flex">
                  <Bone tone="lime" className="h-3 w-32" />
                  <Bone tone="lime" className="h-4 w-28" />
                  <Bone tone="lime" className="h-4 w-20" />
                </div>
              </div>
              <Bone tone="lime" round="rounded-xl" className="h-56 w-full" />
            </div>
            <SkeletonCard className={CARD_ORDER.categories} titleWidth="w-40">
              <div className="flex flex-col gap-5">
                <Bone round="rounded-full" className="h-4.5 w-full" />
                <CategoryRows count={3} />
              </div>
            </SkeletonCard>
            <SkeletonCard className={CARD_ORDER.recent} titleWidth="w-28">
              <ListRows count={9} gap="gap-6" leading />
            </SkeletonCard>
          </div>
          <div className={COLUMN_CLASS}>
            <div className={`${CASH_FLOW_CARD_CLASS} ${CARD_ORDER.cashFlow}`}>
              <div className="flex gap-10">
                {[0, 1].map((column) => (
                  <div key={column} className="flex flex-col gap-3">
                    <Bone tone="violet" className="h-3.5 w-20" />
                    <Bone tone="violet" round="rounded-lg" className="h-10 w-28" />
                  </div>
                ))}
              </div>
              <Bone tone="violet" round="rounded-full" className="my-2 h-2 w-full" />
              <Bone tone="violet" className="h-3.5 w-4/5" />
            </div>
            <SkeletonCard className={CARD_ORDER.incomeSpending} titleWidth="w-56">
              <div className="flex flex-col gap-3.5">
                <Bone className="h-3.5 w-40" />
                <Bone className="h-3.5 w-56" />
              </div>
              <div className="flex h-54 items-end gap-1.5">
                {BARS.map((height, index) => (
                  <Bone
                    key={index}
                    className={`grow ${index % 2 === 1 ? "mr-2" : ""}`}
                    style={{ height: `${height * 100}%` }}
                  />
                ))}
              </div>
            </SkeletonCard>
            <SkeletonCard className={CARD_ORDER.accounts} titleWidth="w-32">
              <ListRows count={5} gap="gap-7" />
            </SkeletonCard>
            <SkeletonCard className={CARD_ORDER.transactions} titleWidth="w-36">
              <div className="flex flex-col gap-3">
                <Bone className="h-4 w-3/4" />
                <Bone className="h-4 w-1/2" />
                <Bone className="h-4 w-2/3" />
              </div>
            </SkeletonCard>
          </div>
        </div>
      </div>
    </>
  );
}

export default OverviewSkeleton;
