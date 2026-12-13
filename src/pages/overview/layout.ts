/*
 * How the overview's page is laid out, shared by the page (OverviewPage)
 * and its skeleton (OverviewSkeleton), so the cards come in where their
 * skeletons were.
 */

/**
 * The page can grow wider than the screen for content that needs it (see
 * AppShell); the overview always fits, truncating long names instead, so
 * its width mustn't depend on them. On wide screens it stops growing and
 * sits in the middle, rather than stretching the cards.
 */
export const PAGE_CLASS =
  "mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pb-8 contain-inline-size lg:px-8";

/** The period's heading and the picker beside it. */
export const PAGE_HEADER_CLASS = "flex flex-wrap items-center justify-between gap-3 pt-2";

/**
 * Two columns that stack independently, so a short card pulls the next one
 * in its column up. On narrow screens they interleave into one, in the
 * order of `CARD_ORDER`.
 */
export const COLUMNS_CLASS =
  "flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)] lg:items-start";
export const COLUMN_CLASS = "contents lg:flex lg:flex-col lg:gap-4";

/** Where each card goes in the one column of a narrow screen. */
export const CARD_ORDER = {
  spent: "order-1 lg:order-none",
  cashFlow: "order-2 lg:order-none",
  incomeSpending: "order-3 lg:order-none",
  categories: "order-4 lg:order-none",
  accounts: "order-5 lg:order-none",
  recent: "order-6 lg:order-none",
  transactions: "order-7 lg:order-none",
} as const;
