/**
 * The queries for the currencies themselves, rather than the amounts in them.
 */

/** A currency formatted in a locale of its own (see currencies.locale). */
export type CurrencyLocale = { code: string; locale: string };

/**
 * Every currency with a locale of its own, by code. No binds. Read the
 * result as `CurrencyLocale`s.
 */
export const LIST_CURRENCY_LOCALES = `
  SELECT code, locale FROM currencies WHERE locale IS NOT NULL ORDER BY code
`;
