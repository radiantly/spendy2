/**
 * The locale each currency's amounts are formatted in (see
 * `CurrencyLocales`), as read from the database.
 */
import { queryOptions } from "@tanstack/react-query";
import type { CurrencyLocales } from "../lib/money.ts";
import type { Database } from "./database.ts";
import { LIST_CURRENCY_LOCALES, type CurrencyLocale } from "./queries/currencies.ts";
import { databaseKey } from "./queryClient.ts";

/** The rows as a map, by code. */
const byCode = (rows: CurrencyLocale[]): CurrencyLocales =>
  new Map(rows.map(({ code, locale }) => [code, locale]));

/**
 * `database`'s currencies' locales, read again after every write (see
 * `refreshAfterWrites`). Read before the database is shown as open (see
 * DatabaseProvider), so the first amounts shown are already in them.
 *
 * The rows are what's cached, and the map is made from them by `select`:
 * read again unchanged, they're shared with the last read, so the map stays
 * the same one and what formats amounts with it isn't rendered again. A
 * write that changes no locale is nearly every write.
 */
export function currencyLocalesQuery(database: Database) {
  return queryOptions({
    queryKey: [...databaseKey(database), "currencyLocales"],
    // The query's columns match the type, and the schema guarantees their types.
    queryFn: async () => (await database.query(LIST_CURRENCY_LOCALES)) as CurrencyLocale[],
    select: byCode,
  });
}
