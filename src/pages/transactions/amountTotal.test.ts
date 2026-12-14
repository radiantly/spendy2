import { describe, expect, it } from "vitest";
import type { ListedTransaction } from "../../db/queries/transactions.ts";
import type { Rates } from "../../lib/rates/rates.ts";
import { READER_LOCALES } from "../../lib/money.ts";
import { fill } from "../../lib/rates/reader.ts";
import { chunkOf } from "../../test/rates.ts";
import { amountTotalLabel, amountTotals } from "./amountTotal.ts";

const ACCOUNTS = [
  { name: "Checking", display_currency: "USD" },
  { name: "Card", display_currency: "USD" },
  { name: "Travel", display_currency: "EUR" },
  { name: "Brokerage", display_currency: null },
];
const CURRENCIES = [
  { code: "EUR", stored_decimals: 2 },
  { code: "GBP", stored_decimals: 2 },
  { code: "JPY", stored_decimals: 0 },
  { code: "SGD", stored_decimals: 2 },
  { code: "USD", stored_decimals: 2 },
];

/** Rates of key 5 (from 2026-01-27), by currency: a day each from its first. */
function ratesOf(byCurrency: Record<string, number[]>): Rates {
  return new Map(
    Object.entries(byCurrency).map(([currency, rates]) => [
      currency,
      new Map([[5, fill(chunkOf(...rates), NaN)]]),
    ]),
  );
}

/** A euro bought 1.25 dollars, 1.6 Singapore dollars and 200 yen. The pound has no rate. */
const RATES = ratesOf({ USD: [1.25], SGD: [1.6], JPY: [200] });

let ids = 0;
/** A transaction of USD 10.00 out of Checking, with `overrides`. */
function transaction(overrides: Partial<ListedTransaction> = {}): ListedTransaction {
  return {
    id: `t${ids++}`,
    timestamp: null,
    sort_key: 1,
    naive_date: "2026-10-05",
    account_name: "Checking",
    counterparty: "Hawker Centre",
    category: null,
    amount: -1000,
    decimals: 2,
    currency: "USD",
    remarks: null,
    transfer_account: null,
    duplicate_of: null,
    conversions: {},
    ...overrides,
  };
}
/** SGD 16.00 out: 10 euros, so USD 12.50 by the rates. */
const sgd = (overrides: Partial<ListedTransaction> = {}) =>
  transaction({ currency: "SGD", amount: -1600, ...overrides });

/** The total of `transactions`, the first of them active unless `active` is. */
const totalOf = (
  transactions: ListedTransaction[],
  active = transactions[0]!,
  rates: Rates = RATES,
) => amountTotals(ACCOUNTS, CURRENCIES, rates)(transactions, active);

describe("amountTotals", () => {
  describe("of transactions in one currency", () => {
    it("adds them up as they are", () => {
      expect(totalOf([transaction(), transaction({ amount: -250 })])).toEqual({
        currency: "USD",
        amount: { amount: -1250, decimals: 2 },
        estimated: false,
      });
    });

    it("takes money in from money out", () => {
      expect(totalOf([transaction(), transaction({ amount: 4000 })])).toMatchObject({
        amount: { amount: 3000, decimals: 2 },
      });
    });

    it("adds amounts stored with different decimals exactly", () => {
      expect(totalOf([transaction(), transaction({ amount: 3333, decimals: 4 })])).toMatchObject({
        amount: { amount: -96_667, decimals: 4 },
      });
    });

    it("is in their currency, not the one their account displays in", () => {
      // Checking displays in USD, and both have a conversion to it.
      const converted = { conversions: { USD: { amount: -1199, decimals: 2 } } };

      expect(totalOf([sgd(converted), sgd(converted)])).toEqual({
        currency: "SGD",
        amount: { amount: -3200, decimals: 2 },
        estimated: false,
      });
    });

    it("needs no rates, even for a currency that has none", () => {
      const pounds = [transaction({ currency: "GBP" }), transaction({ currency: "GBP" })];

      expect(totalOf(pounds, pounds[0], new Map())).toEqual({
        currency: "GBP",
        amount: { amount: -2000, decimals: 2 },
        estimated: false,
      });
    });

    it("is the amount itself for one transaction", () => {
      expect(totalOf([transaction()])).toMatchObject({ amount: { amount: -1000, decimals: 2 } });
    });
  });

  describe("of transactions in several currencies, whose accounts display in the same", () => {
    it("is in that currency, about what the rates make of the others", () => {
      expect(totalOf([sgd(), transaction()])).toEqual({
        currency: "USD",
        amount: { amount: -2250, decimals: 2 },
        estimated: true,
      });
    });

    it("isn't estimated when every other currency's has a conversion stored to it", () => {
      expect(
        totalOf([sgd({ conversions: { USD: { amount: -1199, decimals: 2 } } }), transaction()]),
      ).toEqual({ currency: "USD", amount: { amount: -2199, decimals: 2 }, estimated: false });
    });

    it("is estimated when any one of them is", () => {
      expect(
        totalOf([
          sgd({ conversions: { USD: { amount: -1199, decimals: 2 } } }),
          sgd(),
          transaction(),
        ]),
      ).toEqual({ currency: "USD", amount: { amount: -3449, decimals: 2 }, estimated: true });
    });

    it("goes by the accounts' currency across accounts, whichever is active", () => {
      const transactions = [
        sgd(),
        transaction({ account_name: "Card", currency: "JPY", amount: -2000, decimals: 0 }),
      ];

      // JPY 2,000 is 10 euros too.
      const expected = { currency: "USD", amount: { amount: -2500, decimals: 2 }, estimated: true };
      expect(totalOf(transactions, transactions[0])).toEqual(expected);
      expect(totalOf(transactions, transactions[1])).toEqual(expected);
    });

    it("is none when one of them has no rate", () => {
      expect(totalOf([transaction({ currency: "GBP" }), transaction()])).toBeNull();
      expect(totalOf([sgd(), transaction()], undefined, new Map())).toBeNull();
      expect(totalOf([sgd({ naive_date: "" }), transaction()])).toBeNull();
    });

    it("is none when the accounts' currency has no rate, and a conversion is missing", () => {
      const rates = ratesOf({ SGD: [1.6] });

      expect(totalOf([sgd(), transaction()], undefined, rates)).toBeNull();
    });
  });

  describe("of transactions in several currencies, with no one currency their accounts display in", () => {
    it("is in the active transaction's currency", () => {
      const transactions = [
        transaction({ account_name: "Travel" }),
        sgd({ account_name: "Checking" }),
      ];

      // USD 10.00 is 8 euros, SGD 12.80; SGD 16.00 is USD 12.50.
      expect(totalOf(transactions, transactions[0])).toEqual({
        currency: "USD",
        amount: { amount: -2250, decimals: 2 },
        estimated: true,
      });
      expect(totalOf(transactions, transactions[1])).toEqual({
        currency: "SGD",
        amount: { amount: -2880, decimals: 2 },
        estimated: true,
      });
    });

    it("counts an account that displays each transaction in its own as displaying it in that", () => {
      const transactions = [
        transaction({ account_name: "Brokerage" }),
        sgd({ account_name: "Brokerage" }),
      ];

      expect(totalOf(transactions, transactions[1])).toMatchObject({ currency: "SGD" });
      // In USD both ways, so that's shared: Brokerage's own, and Checking's display.
      expect(totalOf([transaction({ account_name: "Brokerage" }), sgd()], undefined)).toMatchObject(
        { currency: "USD", amount: { amount: -2250 } },
      );
    });

    it("uses a conversion stored to the active transaction's currency", () => {
      const transactions = [
        transaction({ account_name: "Travel" }),
        sgd({ conversions: { USD: { amount: -1199, decimals: 2 } } }),
      ];

      expect(totalOf(transactions, transactions[0])).toEqual({
        currency: "USD",
        amount: { amount: -2199, decimals: 2 },
        estimated: false,
      });
    });

    it("is none when one of them has no rate to it", () => {
      const transactions = [
        transaction({ account_name: "Travel" }),
        transaction({ currency: "GBP" }),
      ];

      expect(totalOf(transactions, transactions[0])).toBeNull();
      expect(totalOf(transactions, transactions[1])).toBeNull();
    });
  });

  it("is none for no transactions", () => {
    expect(totalOf([], transaction())).toBeNull();
  });
});

describe("amountTotalLabel", () => {
  const labelOf = (amount: number, estimated = false, currency = "USD", decimals = 2) =>
    amountTotalLabel({ currency, amount: { amount, decimals }, estimated }, READER_LOCALES);

  it("says money out without a sign, as the amounts are shown", () => {
    expect(labelOf(-123_456)).toBe("Total $1,234.56");
  });

  it("says money in with its plus", () => {
    expect(labelOf(300)).toBe("Total +$3.00");
  });

  it("says about, for a total the exchange rates had a part in", () => {
    expect(labelOf(-1563, true)).toBe("Total ≈ $15.63");
    expect(labelOf(1563, true)).toBe("Total ≈ +$15.63");
  });

  it("says nothing came of it as zero, without a sign", () => {
    expect(labelOf(0)).toBe("Total $0.00");
  });

  it("rounds to the currency's usual decimals", () => {
    expect(labelOf(-96_667, false, "USD", 4)).toBe("Total $9.67");
    expect(labelOf(-2000, true, "JPY", 0)).toBe("Total ≈ ¥2,000");
  });
});
