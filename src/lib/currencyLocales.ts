import { createContext, useContext } from "react";
import { READER_LOCALES, type CurrencyLocales } from "./money.ts";

/**
 * The open database's currencies' locales (see CurrencyLocalesProvider).
 * Outside one, every amount is in the reader's locale.
 */
export const CurrencyLocalesContext = createContext<CurrencyLocales>(READER_LOCALES);

/** The locales to format amounts in, for `formatMoney`. */
export function useCurrencyLocales() {
  return useContext(CurrencyLocalesContext);
}
