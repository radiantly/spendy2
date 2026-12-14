import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { currencyLocalesQuery } from "../../db/currencyLocales.ts";
import { useOpenDatabase } from "../../db/useDatabase.ts";
import { CurrencyLocalesContext } from "../../lib/currencyLocales.ts";
import { READER_LOCALES } from "../../lib/money.ts";

/**
 * Gives the database's pages its currencies' locales, kept up to date as
 * they change. Should reading them fail, every amount is in the reader's
 * locale: legible all the same.
 */
function CurrencyLocalesProvider({ children }: { children: ReactNode }) {
  const { database } = useOpenDatabase();
  const { data = READER_LOCALES } = useQuery(currencyLocalesQuery(database));
  return <CurrencyLocalesContext value={data}>{children}</CurrencyLocalesContext>;
}

export default CurrencyLocalesProvider;
