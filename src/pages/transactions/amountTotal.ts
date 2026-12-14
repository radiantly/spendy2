/**
 * The total of several transactions' amounts, as the table says it under
 * the amounts selected.
 */
import type {
  AccountCurrency,
  Currency,
  ListedTransaction,
} from "../../db/queries/transactions.ts";
import { addAmounts, formatMoney, type Amount, type CurrencyLocales } from "../../lib/money.ts";
import type { Rates } from "../../lib/rates/rates.ts";
import { amountsIn, displayCurrencies } from "./displayAmount.ts";

/**
 * What transactions come to in `currency`. It's `estimated` when the
 * exchange rates made any of their amounts in it, rather than the amount
 * being in it or having a conversion stored to it.
 */
export type AmountTotal = { currency: string; amount: Amount; estimated: boolean };

/** What `of` gives every one of `transactions`, if it gives them all the same. */
function shared(
  transactions: readonly ListedTransaction[],
  of: (transaction: ListedTransaction) => string,
) {
  const first = of(transactions[0]!);
  return transactions.every((transaction) => of(transaction) === first) ? first : undefined;
}

/**
 * Finds what transactions come to together (see `AmountTotal`), `active`
 * being the one of them whose cell is active.
 *
 * Transactions all in one currency are totalled in it, as they are. Those in
 * several are totalled in the currency their accounts display in (an account
 * that displays every transaction in its own counting as displaying each in
 * that), if that's the same for them all, and otherwise in `active`'s own.
 * Each one's amount in that currency is as `amountsIn` finds it. Null when
 * one of them has none, as nothing can be said of the total then, and for no
 * transactions at all.
 */
export function amountTotals(
  accounts: readonly AccountCurrency[],
  currencies: readonly Currency[],
  rates: Rates,
) {
  const displayOf = displayCurrencies(accounts);
  const amountIn = amountsIn(currencies, rates);

  return (
    transactions: readonly ListedTransaction[],
    active: ListedTransaction,
  ): AmountTotal | null => {
    if (transactions.length === 0) return null;
    const currency =
      shared(transactions, (transaction) => transaction.currency) ??
      shared(transactions, (transaction) => displayOf(transaction) ?? transaction.currency) ??
      active.currency;

    let total: Amount = { amount: 0, decimals: 0 };
    let estimated = false;
    for (const transaction of transactions) {
      const converted = amountIn(transaction, currency);
      if (converted.amount === null) return null;
      total = addAmounts(total, converted.amount);
      estimated ||= converted.estimated;
    }
    return { currency, amount: total, estimated };
  };
}

/**
 * A total as the table says it: `Total $12.00` for money out on the whole,
 * and `Total +$3.00` for money in, as the amounts it's of are shown. One
 * that's estimated is about that much: `Total ≈ $12.00`.
 */
export function amountTotalLabel(
  { currency, amount, estimated }: AmountTotal,
  locales: CurrencyLocales,
) {
  return `Total ${estimated ? "≈ " : ""}${formatMoney(amount, currency, locales, { sign: "in" })}`;
}
