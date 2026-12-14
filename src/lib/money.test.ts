import { describe, expect, it } from "vitest";
import {
  addAmounts,
  formatMoney,
  formatMoneyNumber,
  READER_LOCALES as R,
  roundsToZero,
} from "./money.ts";

/** An amount stored with `decimals`: 1234 with 2 is 12.34. */
const a = (amount: number, decimals: number) => ({ amount, decimals });

describe("formatMoney", () => {
  it.each([
    ["USD", "$1,234.50"],
    ["EUR", "€1,234.50"],
    ["CAD", "CA$1,234.50"],
    ["AUD", "A$1,234.50"],
    ["HKD", "HK$1,234.50"],
    ["CNY", "CN¥1,234.50"],
    // Intl puts a no-break space between a code and the number.
    ["SGD", "SGD 1,234.50"],
    ["CHF", "CHF 1,234.50"],
  ])("shows %s with its own symbol, or its code: %s", (currency, expected) => {
    expect(formatMoney(a(123_450, 2), currency, R)).toBe(expected);
  });

  it.each(["en-US", "en-CA", "en-IN", "de-DE", "fr-FR", "ja-JP", "zh-CN", "ar-EG"])(
    "gives no two currencies the same symbol in %s",
    (locale) => {
      const currencies = new Map<string, string[]>();
      for (const currency of Intl.supportedValuesOf("currency")) {
        // Only the number and the spaces around it go: some symbols have
        // their own, like the West African CFA franc's `F CFA` (XOF), not
        // the Central's `FCFA` (XAF).
        const symbol = formatMoney(1, currency, new Map([[currency, locale]]), { whole: true })
          .replace(/[1١]/, "")
          .trim();
        currencies.set(symbol, [...(currencies.get(symbol) ?? []), currency]);
      }
      const shared = [...currencies].filter(([, codes]) => codes.length > 1);
      expect(shared).toEqual([]);
    },
  );

  it("puts text that isn't a currency code after the number", () => {
    expect(formatMoney(a(1000, 2), "POINTS", R)).toBe("10.00 POINTS");
  });

  it("shows the currency's usual decimals, or whole units", () => {
    expect(formatMoney(a(1500, 0), "JPY", R)).toBe("¥1,500");
    expect(formatMoney(a(1000, 0), "USD", R)).toBe("$1,000.00");
    expect(formatMoney(1982.75, "USD", R, { whole: true })).toBe("$1,983");
  });

  it("rounds a stored amount exactly, half away from zero", () => {
    // The float nearest 1.005 is below it, so rounding the float gives 1.00.
    expect(formatMoney(a(1005, 3), "USD", R)).toBe("$1.01");
    expect(formatMoney(a(-1005, 3), "USD", R)).toBe("-$1.01");
  });

  describe("signs", () => {
    it.each([
      ["out", "-$5.00", "$5.00"],
      ["both", "-$5.00", "+$5.00"],
      ["in", "$5.00", "+$5.00"],
    ] as const)("%s: money out is %s, money in %s, zero $0.00", (sign, out, moneyIn) => {
      expect(formatMoney(a(-500, 2), "USD", R, { sign })).toBe(out);
      expect(formatMoney(a(500, 2), "USD", R, { sign })).toBe(moneyIn);
      expect(formatMoney(a(0, 2), "USD", R, { sign })).toBe("$0.00");
    });

    it("shows money out's sign by default", () => {
      expect(formatMoney(a(-500, 2), "USD", R)).toBe("-$5.00");
      expect(formatMoney(a(500, 2), "USD", R)).toBe("$5.00");
    });

    it("puts the sign before a code, or before a number that isn't in a currency", () => {
      expect(formatMoney(a(400_000, 2), "SGD", R, { sign: "in" })).toBe("+SGD 4,000.00");
      expect(formatMoney(a(-400_000, 2), "SGD", R, { sign: "in" })).toBe("SGD 4,000.00");
      expect(formatMoney(a(1000, 2), "POINTS", R, { sign: "in" })).toBe("+10.00 POINTS");
    });

    it.each([
      [a(33, 4), "$0.00"],
      [a(-33, 4), "$0.00"],
      [0.4, "$0"],
      [-0.4, "$0"],
    ])("in: signs %o, which rounds to zero, as zero: %s", (amount, expected) => {
      const whole = typeof amount === "number";
      expect(formatMoney(amount, "USD", R, { whole, sign: "in" })).toBe(expected);
    });

    it("in: signs a number as it does a stored amount", () => {
      expect(formatMoney(-1982.75, "USD", R, { whole: true, sign: "in" })).toBe("$1,983");
      expect(formatMoney(1982.75, "USD", R, { whole: true, sign: "in" })).toBe("+$1,983");
    });
  });
});

describe("formatMoney for crypto", () => {
  it.each([
    [a(12_345, 8), "BTC", "0.00012345 BTC"],
    [a(-123_456_789_012, 8), "DOGE", "-1,234.56789012 DOGE"],
    [a(150_000_000, 8), "DOGE", "1.50000000 DOGE"],
  ])(
    "shows %o %s with every decimal it's stored with, its code after: %s",
    (amount, code, expected) => {
      expect(formatMoney(amount, code, R)).toBe(expected);
    },
  );

  it("writes BTC as it does any code that isn't ISO 4217's, though Intl would format it", () => {
    expect(formatMoney(a(100, 2), "BTC", R)).toBe("1.00 BTC");
  });

  it("signs it as other amounts", () => {
    expect(formatMoney(a(12_345, 8), "BTC", R, { sign: "in" })).toBe("+0.00012345 BTC");
    expect(formatMoney(a(-12_345, 8), "BTC", R, { sign: "in" })).toBe("0.00012345 BTC");
  });

  it("shows a number, like a total, with two decimals, or whole", () => {
    expect(formatMoney(1234.5, "DOGE", R)).toBe("1,234.50 DOGE");
    expect(formatMoney(1234.5, "DOGE", R, { whole: true })).toBe("1,235 DOGE");
  });

  it("writes it in its locale", () => {
    expect(formatMoney(a(123_456_789_012, 8), "DOGE", new Map([["DOGE", "de-DE"]]))).toBe(
      "1.234,56789012 DOGE",
    );
  });
});

describe("formatMoney in a currency's locale", () => {
  const amount = a(123_456_750, 2);

  it("writes a currency without one in the reader's locale (the tests' is en-US)", () => {
    expect(formatMoney(amount, "INR", R)).toBe("₹1,234,567.50");
    expect(formatMoney(amount, "INR", R)).toBe(
      new Intl.NumberFormat(undefined, { style: "currency", currency: "INR" }).format(1234567.5),
    );
  });

  it("groups digits as the locale does", () => {
    expect(formatMoney(amount, "INR", new Map([["INR", "en-IN"]]))).toBe("₹12,34,567.50");
  });

  it("uses the locale's separators, and puts its symbol where the locale does", () => {
    // de-DE puts a no-break space before the symbol.
    expect(formatMoney(amount, "EUR", new Map([["EUR", "de-DE"]]))).toBe("1.234.567,50\u00a0€");
  });

  it("uses the locale's own symbol, even one another currency in another locale has", () => {
    const canadian = new Map([["CAD", "en-CA"]]);
    expect(formatMoney(amount, "CAD", canadian)).toBe("$1,234,567.50");
    expect(formatMoney(amount, "USD", canadian)).toBe("$1,234,567.50");
  });

  it("only applies a locale to its own currency", () => {
    expect(formatMoney(amount, "EUR", new Map([["INR", "en-IN"]]))).toBe("€1,234,567.50");
  });

  it("signs an amount as the locale does", () => {
    const german = new Map([["EUR", "de-DE"]]);
    expect(formatMoney(a(-500, 2), "EUR", german)).toBe("-5,00\u00a0€");
    expect(formatMoney(a(500, 2), "EUR", german, { sign: "in" })).toBe("+5,00\u00a0€");
  });

  it("writes text that isn't a currency code in the locale too", () => {
    expect(formatMoney(amount, "POINTS", new Map([["POINTS", "en-IN"]]))).toBe(
      "12,34,567.50 POINTS",
    );
    expect(formatMoneyNumber(amount, "INR", new Map([["INR", "en-IN"]]))).toBe("12,34,567.50");
  });

  it("treats a locale Intl rejects as none", () => {
    expect(formatMoney(amount, "INR", new Map([["INR", "not a locale!"]]))).toBe("₹1,234,567.50");
  });
});

describe("roundsToZero", () => {
  it.each([
    [a(0, 2), "USD", true],
    [a(1, 2), "USD", false],
    [a(-1, 2), "USD", false],
    [a(49, 4), "USD", true],
    [a(-49, 4), "USD", true],
    [a(50, 4), "USD", false],
    [a(-50, 4), "USD", false],
    [a(4, 1), "JPY", true],
    [a(5, 1), "JPY", false],
    [a(1, 0), "JPY", false],
    // Every stored decimal shows in a currency that isn't ISO 4217's.
    [a(0, 8), "DOGE", true],
    [a(1, 8), "DOGE", false],
    [a(12_345, 8), "BTC", false],
  ])("%o %s: %s", (amount, currency, expected) => {
    expect(roundsToZero(amount, currency)).toBe(expected);
  });

  it("agrees with what formatMoneyNumber shows", () => {
    for (let amount = -60; amount <= 60; amount++) {
      const shown = formatMoneyNumber(a(amount, 4), "USD", R);
      expect(roundsToZero(a(amount, 4), "USD"), `${amount} shows as ${shown}`).toBe(
        /^-?0\.00$/.test(shown),
      );
    }
  });
});

describe("formatMoneyNumber", () => {
  it.each([
    [a(1000, 2), "USD", "10.00"],
    [a(-123_450, 2), "USD", "-1,234.50"],
    [a(10_000, 2), "INR", "100.00"],
    [a(1500, 0), "JPY", "1,500"],
    [a(1234, 3), "BHD", "1.234"],
    [a(12_345, 4), "CLF", "1.2345"],
    [a(1000, 2), "POINTS", "10.00"],
  ])("formats %o %s as %s", (amount, currency, expected) => {
    expect(formatMoneyNumber(amount, currency, R)).toBe(expected);
  });

  it("shows the currency's usual decimals, whatever it's stored with", () => {
    expect(formatMoneyNumber(a(1000, 0), "USD", R)).toBe("1,000.00");
    expect(formatMoneyNumber(a(150_049, 2), "JPY", R)).toBe("1,500");
  });

  it.each([
    // The float nearest 1.005 is below it, so rounding the float gives 1.00.
    [a(1005, 3), "1.01"],
    [a(-1005, 3), "-1.01"],
    [a(3333, 4), "0.33"],
    [a(6667, 4), "0.67"],
    [a(-33, 4), "-0.00"],
  ])("rounds %o half away from zero to %s", (amount, expected) => {
    expect(formatMoneyNumber(amount, "USD", R)).toBe(expected);
  });

  it("formats amounts too large for a float exactly", () => {
    expect(formatMoneyNumber(a(9_007_199_254_740_991, 2), "USD", R)).toBe("90,071,992,547,409.91");
  });

  it.each([
    ["out", "-5.00", "5.00"],
    ["both", "-5.00", "+5.00"],
    ["in", "5.00", "+5.00"],
  ] as const)("signs as formatMoney does, %s: %s and %s", (sign, out, moneyIn) => {
    expect(formatMoneyNumber(a(-500, 2), "USD", R, { sign })).toBe(out);
    expect(formatMoneyNumber(a(500, 2), "USD", R, { sign })).toBe(moneyIn);
    expect(formatMoneyNumber(a(0, 2), "USD", R, { sign })).toBe("0.00");
  });
});

describe("addAmounts", () => {
  it("adds amounts stored with the same decimals", () => {
    expect(addAmounts(a(-1250, 2), a(-375, 2))).toEqual(a(-1625, 2));
    expect(addAmounts(a(-1250, 2), a(2000, 2))).toEqual(a(750, 2));
  });

  it("keeps the decimals of whichever has more", () => {
    expect(addAmounts(a(-1230, 2), a(-45, 3))).toEqual(a(-12_345, 3));
    expect(addAmounts(a(3333, 4), a(-5, 0))).toEqual(a(-46_667, 4));
  });

  it("leaves an amount as it is, added to nothing", () => {
    expect(addAmounts(a(0, 0), a(3333, 4))).toEqual(a(3333, 4));
  });
});
