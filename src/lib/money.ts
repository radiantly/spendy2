/**
 * An amount as the schema stores it: `amount` in units of 10^-`decimals` of
 * its currency (the currency's stored_decimals), so 1234 with 2 is 12.34.
 */
export type Amount = { amount: number; decimals: number };

/** The exact decimal: `-12.30` for -1230 with 2 decimals. */
export function decimalString({ amount, decimals }: Amount): Intl.StringNumericLiteral {
  const digits = String(Math.abs(amount)).padStart(decimals + 1, "0");
  const point = digits.length - decimals;
  const fraction = digits.slice(point);
  // Digits with an optional sign and point: a numeric literal.
  return `${amount < 0 ? "-" : ""}${digits.slice(0, point)}${fraction && `.${fraction}`}` as Intl.StringNumericLiteral;
}

/**
 * The sum of two amounts of one currency, in the decimals of whichever has
 * more: 12.3 and 0.045 are 12.345.
 */
export function addAmounts(a: Amount, b: Amount): Amount {
  const decimals = Math.max(a.decimals, b.decimals);
  return {
    amount: a.amount * 10 ** (decimals - a.decimals) + b.amount * 10 ** (decimals - b.decimals),
    decimals,
  };
}

/**
 * The locale each currency's amounts are formatted in, by code, as the
 * currencies table sets them. A currency without one is formatted in the
 * reader's own locale, the browser's.
 */
export type CurrencyLocales = ReadonlyMap<string, string>;

/** No currency with a locale of its own: every amount in the reader's. */
export const READER_LOCALES: CurrencyLocales = new Map();

/** Whether each locale tag `currencyLocale` was given is one Intl accepts. */
const validTags = new Map<string, boolean>();

/**
 * The locale `currency`'s amounts are formatted in: its own, or undefined
 * for the reader's, as Intl takes it. A tag Intl rejects counts as none, so
 * a mistyped locale in the database doesn't stop amounts showing.
 */
export function currencyLocale(currency: string, locales: CurrencyLocales) {
  const tag = locales.get(currency);
  if (tag === undefined) return undefined;
  let valid = validTags.get(tag);
  if (valid === undefined) {
    try {
      Intl.getCanonicalLocales(tag);
      valid = true;
    } catch {
      valid = false;
    }
    validTags.set(tag, valid);
  }
  return valid ? tag : undefined;
}

/**
 * The formats made so far, by locale and options. Making one takes far
 * longer than formatting with it: showing every amount of a hundred thousand
 * transactions took seconds, making them each time.
 */
const numberFormats = new Map<string, Intl.NumberFormat>();

/**
 * A number format in `locale` (the reader's when undefined) with `options`,
 * made the first time it's asked for. Throws, as making it does, for a
 * currency that isn't three letters.
 */
export function numberFormat(locale: string | undefined, options: Intl.NumberFormatOptions) {
  // A tag is never empty, so "" can stand for the reader's locale.
  const key = `${locale ?? ""} ${JSON.stringify(options)}`;
  let format = numberFormats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(locale, options);
    numberFormats.set(key, format);
  }
  return format;
}

/**
 * The codes Intl knows as ISO 4217's currencies, with symbols and decimals
 * of their own. Not BTC or DOGE: crypto, like any currency added to the
 * database by hand, is written as a number and its code, `0.00012345 BTC`.
 * (Intl would format BTC, as it does any three letters, but as if it had
 * a currency's two decimals.)
 */
const ISO_CURRENCIES: ReadonlySet<string> = new Set(Intl.supportedValuesOf("currency"));

/** Each ISO currency's decimals (see `isoDecimals`), by its code, once worked out. */
const decimalsByCurrency = new Map<string, number>();

/**
 * The number of decimals an ISO currency is usually shown with, e.g. 2 for
 * USD, 0 for JPY. The same in every locale (it's ISO 4217's, as CLDR has
 * it), so en-US stands for them all.
 */
function isoDecimals(currency: string) {
  let decimals = decimalsByCurrency.get(currency);
  if (decimals === undefined) {
    decimals =
      new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
    decimalsByCurrency.set(currency, decimals);
  }
  return decimals;
}

/**
 * The number of decimals `amount` is shown with: its ISO currency's usual
 * ones, or, in a currency that isn't one (crypto), every decimal it's stored
 * with, as its amounts can be far smaller than a hundredth. A number (like a
 * total summed in SQL) in such a currency is shown with two.
 */
function shownDecimals(amount: number | Amount, currency: string) {
  if (ISO_CURRENCIES.has(currency)) return isoDecimals(currency);
  return typeof amount === "number" ? 2 : amount.decimals;
}

/**
 * Whether a stored amount is zero at the decimals it's shown with, as
 * `formatMoney` rounds it: 0.004 USD is, 0.005 isn't, and 0.00012345 BTC
 * isn't either.
 */
export function roundsToZero(amount: Amount, currency: string) {
  const hidden = amount.decimals - shownDecimals(amount, currency);
  // Half of the smallest unit shown rounds away from zero, to that unit.
  return Math.abs(amount.amount) < (hidden > 0 ? 10 ** hidden / 2 : 1);
}

/**
 * What `Intl.NumberFormat` should format: a stored amount as its exact
 * decimal, so it rounds without a float in between (1.005 to 1.01, where the
 * float 1.005 is just below it).
 */
export function formattable(amount: number | Amount) {
  return typeof amount === "number" ? amount : decimalString(amount);
}

export type MoneyFormat = {
  /** Rounded to whole units: `$1,983` rather than `$1,982.75`. */
  whole?: boolean;
  /**
   * Which amounts show their sign: money out, `-$5.00` (the default); both,
   * `-$5.00` and `+$5.00`; or money in, `+$5.00`, where most amounts are
   * money out and a minus on each would be noise, so money out is `$5.00`.
   */
  sign?: "out" | "both" | "in";
};

/** The number's part of `formatMoney`'s options. */
function numberOptions(
  amount: number | Amount,
  currency: string,
  { whole, sign = "out" }: MoneyFormat,
): Intl.NumberFormatOptions {
  const decimals = whole ? 0 : shownDecimals(amount, currency);
  const moneyIn = (typeof amount === "number" ? amount : amount.amount) > 0;
  const signDisplay: Record<typeof sign, Intl.NumberFormatOptions["signDisplay"]> = {
    out: "auto",
    both: "exceptZero",
    in: moneyIn ? "exceptZero" : "never",
  };
  return {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    signDisplay: signDisplay[sign],
  };
}

/**
 * An amount with its currency's symbol, `-$46.20`, or its code where it has
 * none, `CHF 12.00`, formatted in the currency's locale (see
 * `CurrencyLocales`): `₹12,34,567.50` in en-IN, `1.234,50 €` in de-DE. Within
 * one locale no two currencies share a symbol (en-US writes the Canadian
 * dollar `CA$`, en-CA writes it `$` and the US dollar `US$`); currencies
 * given different locales can. A code that isn't ISO 4217's (crypto, or
 * any text) goes after the number, `0.00012345 BTC` (see `shownDecimals`). A
 * stored amount is rounded exactly; a number (like a total summed in SQL) is
 * in whole units of the currency.
 */
export function formatMoney(
  amount: number | Amount,
  currency: string,
  locales: CurrencyLocales,
  format: MoneyFormat = {},
) {
  if (!ISO_CURRENCIES.has(currency))
    return `${formatMoneyNumber(amount, currency, locales, format)} ${currency}`;
  return numberFormat(currencyLocale(currency, locales), {
    ...numberOptions(amount, currency, format),
    style: "currency",
    currency,
    currencyDisplay: "symbol",
  }).format(formattable(amount));
}

/**
 * `formatMoney`'s number without the currency: `-46.20`, or `46.20` and
 * `+46.20` for `sign: "in"`, in the currency's locale.
 */
export function formatMoneyNumber(
  amount: number | Amount,
  currency: string,
  locales: CurrencyLocales,
  format: MoneyFormat = {},
) {
  return numberFormat(
    currencyLocale(currency, locales),
    numberOptions(amount, currency, format),
  ).format(formattable(amount));
}
