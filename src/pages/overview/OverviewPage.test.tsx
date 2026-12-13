import { beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { page, userEvent, type Locator } from "vitest/browser";
import {
  appendDatabasePart,
  downloadDatabase,
  downloadDatabasePart,
  replaceDatabase,
} from "../../api/database.ts";
import { renderApp } from "../../test/renderAuthPage.tsx";
import { pageWidth, rect } from "../../test/renderAuthPage.tsx";
import { itFailsInFirefox } from "../../test/browsers.ts";
import { SOURCE_HASH_SQL, transactionId } from "../../test/fixtures.ts";
import { holdNext } from "../../test/holdNext.ts";
import { preferDark, preferReducedMotion } from "../../test/media.ts";
import { chunkOf, serveRates } from "../../test/rates.ts";
import { loggedIn, savedElsewhere, storedDatabase } from "../../test/storedDatabase.ts";

vi.mock("../../api/database.ts", () => ({
  downloadDatabase: vi.fn(),
  downloadDatabasePart: vi.fn(),
  replaceDatabase: vi.fn(),
  appendDatabasePart: vi.fn(),
}));
vi.mock("../../api/databaseUpdates.ts", () => ({ watchDatabase: vi.fn() }));
// A fixed today; faking Date itself stops expect.element's retries.
vi.mock("../../lib/period.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/period.ts")>()),
  today: () => "2026-10-09",
}));

/** A transaction's SQL. Amounts are in whole units, stored in hundredths: every currency here has 2. */
const insert = (
  n: number,
  date: string,
  account: string,
  amount: number,
  counterparty: string,
  category: string | null,
  extra: {
    currency?: string;
    /** The amount in other currencies. */
    conversions?: Record<string, number>;
    transfer?: string;
    duplicateOf?: string;
  } = {},
) => `
  INSERT INTO transactions (sort_key, id, source, account_name, transfer_account, amount, currency, counterparty, category, duplicate_of, naive_date)
  VALUES (${n}, '${transactionId(n)}', ${SOURCE_HASH_SQL}, '${account}', ${extra.transfer ? `'${extra.transfer}'` : "NULL"},
    ${Math.round(amount * 100)}, '${extra.currency ?? "USD"}',
    '${counterparty}', ${category === null ? "NULL" : `'${category}'`},
    ${extra.duplicateOf ? `'${extra.duplicateOf}'` : "NULL"}, '${date}')
  ${Object.entries(extra.conversions ?? {})
    .map(
      ([currency, value]) =>
        `; INSERT INTO conversions VALUES ('${transactionId(n)}', '${currency}', ${Math.round(value * 100)})`,
    )
    .join("")}
`;

/** The accounts, source and categories DATA's transactions are in. */
const SETUP = [
  `INSERT INTO accounts VALUES ('Everyday Checking', 'USD', 'Bank', '••4821'),
    ('Rewards Card', 'USD', 'Card', '••3307'), ('Travel Card', 'EUR', 'Card', '••5512'),
    ('Savings', 'USD', 'Bank', '••1190'), ('India Savings', 'INR', 'Bank', NULL)`,
  `INSERT INTO sources (hash, remarks, import_timestamp) VALUES (${SOURCE_HASH_SQL}, 'statement.csv', 1791374400)`,
  `INSERT INTO categories VALUES ('Food', NULL), ('Groceries', 'Food'), ('Dining out', 'Food'),
    ('Housing', NULL), ('Rent', 'Housing'), ('Health', NULL), ('Income', NULL), ('Salary', 'Income')`,
];

/** Today is Oct 9, 2026 (see the mock of period.ts). */
const DATA = [
  ...SETUP,
  insert(1, "2026-08-03", "Everyday Checking", 2560, "Acme Corp Payroll", "Salary"),
  insert(14, "2026-08-20", "Rewards Card", -1240, "Corner Market", "Groceries"),
  insert(2, "2026-09-02", "Everyday Checking", -1300, "Parkside Apartments", "Rent"),
  insert(3, "2026-09-05", "Rewards Card", -200, "Corner Market", "Groceries"),
  insert(4, "2026-09-20", "Rewards Card", -50, "Noodle Bar", "Dining out"),
  insert(5, "2026-10-01", "Everyday Checking", -1300, "Parkside Apartments", "Rent"),
  insert(6, "2026-10-03", "Everyday Checking", 2560, "Acme Corp Payroll", "Salary"),
  insert(7, "2026-10-04", "Rewards Card", -46.2, "Corner Market", "Groceries"),
  insert(8, "2026-10-06", "Travel Card", -24, "Café Sol", "Dining out", {
    currency: "EUR",
    conversions: { USD: -26.4 },
  }),
  insert(9, "2026-10-07", "Rewards Card", -32, "SQ *KINDLING", null),
  insert(10, "2026-10-07", "Rewards Card", -18.4, "Café Lumen", "Dining out"),
  insert(11, "2026-10-08", "Everyday Checking", -300, "Transfer to Savings", null, {
    transfer: "Savings",
  }),
  insert(12, "2026-10-08", "Rewards Card", -18.4, "Café Lumen", "Dining out", {
    duplicateOf: transactionId(10),
  }),
  insert(13, "2026-10-09", "India Savings", -5000, "Apollo Pharmacy", "Health", {
    currency: "INR",
  }),
].join(";");

beforeEach(async () => {
  vi.mocked(downloadDatabase).mockReset();
  vi.mocked(replaceDatabase).mockReset();
  vi.mocked(appendDatabasePart).mockReset();
  vi.mocked(downloadDatabasePart).mockReset();
  await page.viewport(1400, 1000);
});

async function opened(sql = DATA) {
  await loggedIn(await storedDatabase(sql));
  const app = await renderApp("/");
  await expect.element(page.getByRole("heading", { level: 1 })).toBeVisible();
  return app;
}

const region = (name: string) => page.getByRole("region", { name });
const colorOf = (locator: Locator) => getComputedStyle(locator.element()).color;
/** What `color` (any CSS colour) computes to as a background. */
function backgroundOf(color: string) {
  const probe = document.createElement("span");
  probe.style.backgroundColor = color;
  document.body.append(probe);
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return computed;
}
/** The colour a Tailwind text colour class gives. */
function colorOfClass(className: string) {
  const probe = document.createElement("span");
  probe.className = className;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}
// Intl puts thin spaces around the dash in date ranges.
const range = (text: string) => new RegExp(text.replaceAll(" – ", "\\s–\\s"));

describe("OverviewPage", () => {
  it("shows this month", async () => {
    await opened();

    await expect
      .element(page.getByRole("heading", { level: 1 }))
      .toMatchTextContent("October 2026");
    await expect
      .element(page.getByRole("button", { name: "This month" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  describe("the period it starts on", () => {
    /** SETUP with these transactions. */
    const withTransactions = (...transactions: string[]) => [...SETUP, ...transactions].join(";");
    const heading = () => page.getByRole("heading", { level: 1 });
    const pressed = (name: string) =>
      expect.element(page.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");

    it("is last month when this month has no transactions", async () => {
      await opened(
        withTransactions(
          insert(1, "2026-09-02", "Everyday Checking", -1300, "Parkside Apartments", "Rent"),
        ),
      );

      await expect.element(heading()).toMatchTextContent("September 2026");
      await pressed("Last month");
    });

    it("is all time when last month has none either", async () => {
      await opened(
        withTransactions(
          insert(1, "2026-08-20", "Rewards Card", -1240, "Corner Market", "Groceries"),
        ),
      );

      await expect.element(heading()).toMatchTextContent(range("Aug – Oct 2026"));
      await pressed("All");
    });

    it("is this month with only a transfer in it", async () => {
      await opened(
        withTransactions(
          insert(1, "2026-09-02", "Everyday Checking", -1300, "Parkside Apartments", "Rent"),
          insert(2, "2026-10-08", "Everyday Checking", -300, "Transfer to Savings", null, {
            transfer: "Savings",
          }),
        ),
      );

      await expect.element(heading()).toMatchTextContent("October 2026");
      await pressed("This month");
    });

    // Months count any transaction, so it can start on a month with nothing
    // in the currency the overview's in.
    it("is this month with only a transaction in another currency than the overview's", async () => {
      await opened(
        withTransactions(
          insert(1, "2026-09-02", "Everyday Checking", -1300, "Parkside Apartments", "Rent"),
          insert(2, "2026-09-05", "Rewards Card", -200, "Corner Market", "Groceries"),
          insert(3, "2026-10-09", "India Savings", -5000, "Apollo Pharmacy", "Health", {
            currency: "INR",
          }),
        ),
      );

      await expect.element(heading()).toMatchTextContent("October 2026");
      await expect.element(region("Spent")).toMatchTextContent(/SPENT · OCTOBER\s*\$0/i);
    });

    it("stays as transactions come in for this month", async () => {
      await opened(
        withTransactions(
          insert(1, "2026-09-02", "Everyday Checking", -1300, "Parkside Apartments", "Rent"),
        ),
      );
      await expect.element(heading()).toMatchTextContent("September 2026");

      await savedElsewhere(
        [
          insert(2, "2026-10-01", "Everyday Checking", -20, "Corner Market", "Groceries"),
          `UPDATE transactions SET amount = -150000 WHERE id = '${transactionId(1)}'`,
        ].join(";"),
      );

      // September's, changed.
      await expect.element(region("Spent")).toMatchTextContent(/SPENT · SEPTEMBER\s*\$1,500/i);
      await expect.element(heading()).toMatchTextContent("September 2026");
      await pressed("Last month");
    });
  });

  it("says there's nothing to show without transactions", async () => {
    await loggedIn(null);
    await renderApp("/");

    // The transactions page, hidden, says so too.
    await expect.element(page.getByText("No transactions yet.").shown()).toBeVisible();
  });

  describe("spent", () => {
    it("adds up spending in the currency's accounts, leaving out transfers and duplicates", async () => {
      await opened();

      // Rent 1,300 + groceries 46.20 + 32 + 18.40. Café Sol is on the card shown in EUR.
      await expect.element(region("Spent")).toMatchTextContent(/SPENT · OCTOBER\s*\$1,397/i);
    });

    it("compares with the same days last month", async () => {
      await opened();

      // Sep 1 – 9: 1,500.
      await expect.element(region("Spent")).toMatchTextContent(range("down 7%vs Sep 1 – 9"));
    });

    it("names the biggest categories", async () => {
      await opened();

      const top = region("Spent").getByRole("listitem");
      await expect.element(top.nth(0)).toMatchTextContent("Housing$1,300");
      await expect.element(top.nth(1)).toMatchTextContent("Food$65");
      expect(top.elements()).toHaveLength(2);
    });

    it("charts the spending adding up over the period", async () => {
      await opened();

      await expect
        .element(region("Spent").getByRole("img"))
        .toHaveAccessibleName("Spending added up from Oct 1, 2026 to Oct 9, 2026, reaching $1,397");
    });
  });

  it("shows money in against money out", async () => {
    await opened();

    await expect.element(region("Cash flow")).toMatchTextContent(/Money in\s*\$2,560/);
    await expect.element(region("Cash flow")).toMatchTextContent(/Money out\s*\$1,397/);
    await expect
      .element(region("Cash flow"))
      .toMatchTextContent("You spent 55% of what came in. +$1,163 net.");
  });

  describe("at a glance", () => {
    const card = () => region("At a glance");

    it("counts the uncategorized, and else those in other currencies", async () => {
      await opened();

      await expect
        .element(card())
        .toMatchTextContent(/^At a glanceuncategorized →1foreign spends0$/);
    });

    it("links the uncategorized, and the foreign spends only when there are any", async () => {
      await opened();
      await expect.element(card()).toBeVisible();

      await expect
        .element(card().getByRole("link", { name: "1 uncategorized" }))
        .toHaveAttribute("href", "/transactions");
      expect(card().getByRole("link").elements()).toHaveLength(1);
    });

    it("counts the transactions when none are uncategorized", async () => {
      await opened(
        [
          DATA,
          insert(15, "2026-10-02", "Travel Card", -10, "Airport Taxi", "Dining out", {
            conversions: { EUR: -9.2 },
          }),
        ].join(";"),
      );

      await userEvent.selectOptions(page.getByRole("combobox", { name: "Currency" }), "EUR");

      // Café Sol, and Airport Taxi in USD.
      await expect
        .element(card())
        .toMatchTextContent(/^At a glancetransactions2foreign spends →1$/);
      await expect
        .element(card().getByRole("link", { name: "1 foreign spends" }))
        .toHaveAttribute("href", "/transactions");
    });

    it("counts as foreign spends those in accounts shown in the currency picked, converted or not", async () => {
      await opened(
        [
          DATA,
          insert(15, "2026-10-08", "Rewards Card", -10, "London Cab", "Dining out", {
            currency: "GBP",
          }),
          insert(16, "2026-10-02", "Travel Card", -20, "London Pub", "Dining out", {
            currency: "GBP",
          }),
          insert(17, "2026-10-02", "Travel Card", -30, "Paris Cab", "Dining out", {
            currency: "GBP",
            conversions: { EUR: -35 },
          }),
        ].join(";"),
      );
      await expect.element(card()).toMatchTextContent(/uncategorized →1foreign spends →1$/);

      await userEvent.selectOptions(page.getByRole("combobox", { name: "Currency" }), "EUR");

      // Café Sol's 24 and Paris Cab's 35; London Pub isn't converted, but
      // it's a spend in another currency all the same.
      await expect.element(region("Spent")).toMatchTextContent("€59");
      await expect
        .element(card())
        .toMatchTextContent(/^At a glancetransactions3foreign spends →2$/);
    });
  });

  describe("transactions without a conversion stored", () => {
    /**
     * This month's, with three more on the Rewards Card (shown in dollars) in
     * other currencies. Two aren't converted: London Cab's 10 pounds, and
     * Zurich Tram's 20 francs. Paris Cab's 24 euros are, to 26.40 dollars.
     */
    const UNCONVERTED = [
      DATA,
      insert(15, "2026-10-08", "Rewards Card", -10, "London Cab", "Dining out", {
        currency: "GBP",
      }),
      insert(16, "2026-10-08", "Rewards Card", -20, "Zurich Tram", "Dining out", {
        currency: "CHF",
      }),
      insert(17, "2026-10-08", "Rewards Card", -24, "Paris Cab", "Dining out", {
        currency: "EUR",
        conversions: { USD: -26.4 },
      }),
    ].join(";");
    /**
     * A euro bought 1.25 dollars and 0.8 pounds: 10 pounds is 15.625 dollars.
     * The franc has no rates.
     */
    const rates = (path: string) =>
      path === "/USD-5" ? chunkOf(1.25) : path === "/GBP-5" ? chunkOf(0.8) : undefined;
    const spent = () => region("Spent");
    const asterisk = () => spent().getByRole("button", { name: "About this amount" });
    // By its text: hidden, it has no role to be found by.
    const note = () => spent().getByText(/foreign currency transactions? /);
    /**
     * How far the note is from where the asterisk's glyph ends, as it's
     * drawn: 53% of the way down its line, as measured in Chromium and
     * Firefox (WebKit's canvas doesn't give the glyph's descent).
     */
    const gapUnderGlyph = () => {
      const { top, height } = rect(asterisk());
      return rect(note()).top - (top + height * 0.53);
    };
    it("counts them through the exchange rates of their days, and says so by the amount", async () => {
      serveRates(rates);

      await opened(UNCONVERTED);

      // 1,423 stored, and London Cab's 15.63.
      await expect.element(spent()).toMatchTextContent("$1,439*");
      await expect
        .element(note())
        .toHaveTextContent(
          "1 foreign currency transaction automatically converted, 1 left out (missing conversions)",
        );
    });

    it("leaves them out without the rates, and says so by the amount", async () => {
      await opened(UNCONVERTED);

      await expect.element(asterisk()).toBeVisible();
      await expect.element(spent()).toMatchTextContent("$1,423*");
      await expect
        .element(note())
        .toHaveTextContent("2 foreign currency transactions left out (missing conversions)");
    });

    it("on a phone, keeps what the asterisk says off the page's width, and shows it on screen when pressed", async () => {
      await page.viewport(375, 812);
      await opened(UNCONVERTED);
      await expect.element(asterisk()).toBeVisible();
      // Hidden, it doesn't make the page any wider than the screen.
      await expect.element(note()).not.toBeVisible();
      expect(document.documentElement.scrollWidth).toBe(pageWidth());

      await userEvent.click(asterisk());

      await expect.element(note()).toBeVisible();
      expect(rect(note()).left).toBeGreaterThanOrEqual(0);
      expect(rect(note()).right).toBeLessThanOrEqual(pageWidth());
      expect(document.documentElement.scrollWidth).toBe(pageWidth());
      // Close under the glyph, not the bottom of its line: its margin, 0.125rem.
      expect(gapUnderGlyph()).toBeCloseTo(2, 0);
    });

    it("on a wide screen, shows what the asterisk says down and to the right of it", async () => {
      await page.viewport(1280, 900);
      await opened(UNCONVERTED);

      await userEvent.click(asterisk());

      await expect.element(note()).toBeVisible();
      expect(rect(note()).left).toBeCloseTo(rect(asterisk()).right, 0);
      // Close under the glyph, not the bottom of its line: its margin, 0.125rem.
      expect(gapUnderGlyph()).toBeCloseTo(2, 0);
    });

    it("shows what the asterisk says light on dark, on the lime card, in either theme", async () => {
      await preferDark();
      await opened(UNCONVERTED);

      await userEvent.click(asterisk());
      await userEvent.unhover(asterisk());

      await expect.element(note()).toBeVisible();
      const { backgroundColor, color } = getComputedStyle(note().element());
      // #0f0f0f and #f4f1ea, as in light mode: not the page's colours, which swap.
      expect(backgroundColor).toBe("rgb(15, 15, 15)");
      expect(color).toBe("rgb(244, 241, 234)");
    });

    it("fades what the asterisk says in and out", async () => {
      await opened(UNCONVERTED);
      // Which of its properties have started to change gradually.
      let faded: string[] = [];
      note()
        .element()
        .addEventListener("transitionrun", (event) =>
          faded.push((event as TransitionEvent).propertyName),
        );

      await userEvent.click(asterisk());

      await expect.element(note()).toBeVisible();
      await expect.poll(() => faded).toContain("opacity");
      await expect.poll(() => getComputedStyle(note().element()).opacity).toBe("1");

      faded = [];
      // Pressed again, and no longer hovered, which would keep it open.
      await userEvent.click(asterisk());
      await userEvent.unhover(asterisk());

      await expect.poll(() => faded).toContain("opacity");
      await expect.element(note()).not.toBeVisible();
    });

    it("has no asterisk when every transaction has an amount stored", async () => {
      const asked = serveRates(rates);

      await opened();

      await expect.element(spent()).toMatchTextContent("$1,397");
      expect(asterisk().query()).toBeNull();
      expect(spent().element().textContent).not.toContain("*");
      // Nothing to convert: no rates are asked for.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(asked).toEqual([]);
    });

    it("shows as it is without them first, then with them once the rates arrive", async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      serveRates(async (path) => {
        await held;
        return rates(path);
      });

      await opened(UNCONVERTED);

      await expect.element(spent()).toMatchTextContent("$1,423*");
      await expect
        .element(note())
        .toHaveTextContent("2 foreign currency transactions left out (missing conversions)");
      release();
      await expect.element(spent()).toMatchTextContent("$1,439*");
    });

    it("stays as it is when the rates fail", async () => {
      const asked = serveRates(() => 500);

      await opened(UNCONVERTED);

      await expect.poll(() => asked.length).toBeGreaterThan(0);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await expect.element(spent()).toMatchTextContent("$1,423*");
      expect(page.getByRole("alert").query()).toBeNull();
    });

    it("asks only for the rates those transactions need", async () => {
      const asked = serveRates(rates);

      await opened(UNCONVERTED);

      await expect.element(spent()).toMatchTextContent("$1,439*");
      // The franc's chunks are looked for back to the first there could be.
      expect(asked.toSorted()).toEqual([
        "/CHF-2",
        "/CHF-3",
        "/CHF-4",
        "/CHF-5",
        "/GBP-5",
        "/USD-5",
      ]);
    });

    it("shows the note while the asterisk is hovered", async () => {
      serveRates(rates);
      await opened(UNCONVERTED);
      await expect.element(spent()).toMatchTextContent("$1,439*");
      await expect.element(note()).not.toBeVisible();

      await userEvent.hover(asterisk());
      await expect.element(note()).toBeVisible();

      await userEvent.unhover(asterisk());
      await expect.element(note()).not.toBeVisible();
    });

    it("shows the note when the asterisk is pressed, until it's pressed again", async () => {
      serveRates(rates);
      await opened(UNCONVERTED);
      await expect.element(spent()).toMatchTextContent("$1,439*");

      await userEvent.click(asterisk());
      await userEvent.unhover(asterisk());
      await expect.element(note()).toBeVisible();
      await expect.element(asterisk()).toHaveAttribute("aria-expanded", "true");

      await userEvent.click(asterisk());
      await userEvent.unhover(asterisk());
      await expect.element(note()).not.toBeVisible();
    });

    it("shows the note while the keyboard has the asterisk, and hides it with Escape", async () => {
      serveRates(rates);
      await opened(UNCONVERTED);
      await expect.element(spent()).toMatchTextContent("$1,439*");
      // The currency picker comes after it.
      const picker = page.getByRole("combobox", { name: "Currency" });
      picker.element().focus();

      await userEvent.keyboard("{Shift>}{Tab}{/Shift}");

      await expect.element(asterisk()).toHaveFocus();
      await expect.element(note()).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(note()).not.toBeVisible();
    });

    it("describes the asterisk by its note", async () => {
      serveRates(rates);
      await opened(UNCONVERTED);
      await expect.element(spent()).toMatchTextContent("$1,439*");

      await expect
        .element(asterisk())
        .toHaveAccessibleDescription(
          "1 foreign currency transaction automatically converted, 1 left out (missing conversions)",
        );
    });

    it("marks an amount the rates gave in Recent, and not one stored", async () => {
      serveRates(rates);
      await opened(UNCONVERTED);
      await expect.element(spent()).toMatchTextContent("$1,439*");

      const row = (name: string) =>
        region("Recent").getByText(name, { exact: true }).element().closest("li")!.textContent;
      // London Cab's is by the rates; Paris Cab's conversion is stored, and exact.
      await expect.poll(() => row("London Cab")).toMatch(/-£10\.00≈ -\$15\.63$/);
      expect(row("Paris Cab")).toMatch(/-€24\.00-\$26\.40$/);
      expect(row("Paris Cab")).not.toContain("≈");
      // Zurich Tram has neither.
      expect(row("Zurich Tram")).not.toContain("≈");
    });

    it("counts them where the money went, and in their account's", async () => {
      serveRates(rates);
      await opened(UNCONVERTED);
      await expect.element(spent()).toMatchTextContent("$1,439*");

      // Food: 46.20 of groceries, and dining out at Café Lumen (18.40), Paris
      // Cab (26.40) and London Cab (15.63).
      await expect.element(region("Where it went")).toMatchTextContent("$107");
    });

    it("counts them for the period before, which the change compares with", async () => {
      // Last month's only spending by Oct 9 is in pounds: without rates there is nothing to compare with.
      const sql = [
        ...SETUP,
        insert(1, "2026-09-05", "Rewards Card", -10, "London Cab", null, { currency: "GBP" }),
        insert(2, "2026-10-05", "Rewards Card", -31.25, "Corner Market", null),
      ].join(";");
      serveRates(rates);

      await opened(sql);

      // 31.25 against 15.63: up 100%.
      await expect.element(spent()).toMatchTextContent(/100%/);
    });
  });

  describe("where it went", () => {
    it("lists spending by top-level category, most first, uncategorized last", async () => {
      await opened();

      const rows = region("Where it went").getByRole("listitem");
      await expect.element(rows.nth(0)).toMatchTextContent(/Housing.*93%\$1,300/);
      await expect.element(rows.nth(1)).toMatchTextContent(/Food.*5%\$65/);
      await expect.element(rows.nth(2)).toMatchTextContent(/Uncategorized2%\$32/);
    });

    it("keeps the bars inside the card when more went uncategorized than anywhere", async () => {
      await opened(
        [DATA, insert(15, "2026-10-02", "Rewards Card", -2000, "Mystery Shop", null)].join(";"),
      );
      const card = region("Where it went");
      await expect.element(card).toMatchTextContent(/Uncategorized.*\$2,032/);

      const { right } = card.element().getBoundingClientRect();
      for (const element of card.element().querySelectorAll("*"))
        expect(element.getBoundingClientRect().right).toBeLessThanOrEqual(right);
    });

    it("opens a category into its subcategories", async () => {
      await opened();
      const food = region("Where it went").getByRole("button", { name: /Food/ });
      await expect.element(food).toHaveAttribute("aria-expanded", "false");

      await userEvent.click(food);

      await expect.element(food).toHaveAttribute("aria-expanded", "true");
      const subs = region("Where it went").getByRole("list").nth(1).getByRole("listitem");
      await expect.element(subs.nth(0)).toMatchTextContent("Groceries$46");
      await expect.element(subs.nth(1)).toMatchTextContent("Dining out$18");
    });

    it("opens and closes a category clicked anywhere on its row but its name", async () => {
      await opened();
      const card = region("Where it went");
      const food = card.getByRole("button", { name: "Food subcategories" });

      await userEvent.click(card.getByText("$65", { exact: true }));
      await expect.element(food).toHaveAttribute("aria-expanded", "true");

      await userEvent.click(card.getByText("5%", { exact: true }));
      await expect.element(food).toHaveAttribute("aria-expanded", "false");
    });

    it("links each category's name, without opening it", async () => {
      await opened();
      const card = region("Where it went");
      const food = card.getByRole("link", { name: "Food: $65" });
      await expect.element(food).toHaveAttribute("href", "/transactions");
      await expect
        .element(card.getByRole("link", { name: "Uncategorized: $32" }))
        .toHaveAttribute("href", "/transactions");
      // Held on to: the overview is hidden once the link's followed.
      const toggle = card.getByRole("button", { name: "Food subcategories" }).element();

      await userEvent.click(food);

      await expect
        .element(page.getByRole("link", { name: "Transactions" }))
        .toHaveAttribute("aria-current", "page");
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
    });

    it("links each subcategory's name", async () => {
      await opened();
      await userEvent.click(region("Where it went").getByRole("button", { name: /Food/ }));

      await expect
        .element(region("Where it went").getByRole("link", { name: "Groceries in Food: $46" }))
        .toHaveAttribute("href", "/transactions");
    });

    it("lists spending on a category itself as uncategorized, last", async () => {
      await opened(
        [DATA, insert(15, "2026-10-02", "Rewards Card", -60, "Big Box", "Food")].join(";"),
      );

      await userEvent.click(region("Where it went").getByRole("button", { name: /Food/ }));

      const subs = region("Where it went").getByRole("list").nth(1).getByRole("listitem");
      await expect.element(subs.nth(0)).toMatchTextContent("Groceries$46");
      await expect.element(subs.nth(1)).toMatchTextContent("Dining out$18");
      await expect.element(subs.nth(2)).toMatchTextContent("Uncategorized$60");
    });

    // React only warns about rows sharing a key, and mixes up their state later.
    const sameKeyWarnings = (error: MockInstance<typeof console.error>) =>
      error.mock.calls.filter(([message]) => String(message).includes("same key"));

    it("keeps a category named Uncategorized apart from spending without one", async () => {
      const error = vi.spyOn(console, "error");
      await opened(
        [
          DATA,
          "INSERT INTO categories VALUES ('Uncategorized', NULL)",
          insert(15, "2026-10-02", "Rewards Card", -10, "Mystery Shop", "Uncategorized"),
        ].join(";"),
      );

      const rows = region("Where it went").getByRole("listitem");
      await expect.element(rows.nth(2)).toMatchTextContent(/Uncategorized.*\$10/);
      await expect.element(rows.nth(3)).toMatchTextContent(/Uncategorized.*\$32/);
      expect(sameKeyWarnings(error)).toEqual([]);
    });

    it("keeps a subcategory named Uncategorized apart from spending on the category itself", async () => {
      const error = vi.spyOn(console, "error");
      await opened(
        [
          DATA,
          "INSERT INTO categories VALUES ('Uncategorized', 'Food')",
          insert(15, "2026-10-02", "Rewards Card", -10, "Mystery Shop", "Uncategorized"),
          insert(16, "2026-10-02", "Rewards Card", -60, "Big Box", "Food"),
        ].join(";"),
      );

      await userEvent.click(region("Where it went").getByRole("button", { name: /Food/ }));

      const subs = region("Where it went").getByRole("list").nth(1).getByRole("listitem");
      await expect.element(subs.nth(2)).toMatchTextContent("Uncategorized$10");
      await expect.element(subs.nth(3)).toMatchTextContent("Uncategorized$60");
      expect(sameKeyWarnings(error)).toEqual([]);
    });
  });

  it("lists every account, busiest first, in its own currency", async () => {
    await opened();

    const accounts = region("Accounts").getByRole("listitem");
    await expect.element(accounts.nth(0)).toHaveTextContent("Rewards Card[Card] ••3307In$0Out-$97");
    // Transfers are left out.
    await expect
      .element(accounts.nth(1))
      .toHaveTextContent("Everyday Checking[Bank] ••4821In+$2,560Out-$1,300");
    await expect.element(accounts.nth(2)).toMatchTextContent(/^India Savings.*Out-₹5,000$/);
    await expect.element(accounts.nth(3)).toMatchTextContent(/^Travel Card.*Out-€24$/);
    await expect.element(accounts.nth(4)).toHaveTextContent("Savings[Bank] ••1190In$0Out$0");
  });

  it("counts other currencies in an account's own through their conversions", async () => {
    await opened(
      [
        DATA,
        insert(15, "2026-10-02", "Travel Card", -10, "Airport Taxi", "Dining out", {
          conversions: { EUR: -9.2 },
        }),
      ].join(";"),
    );

    await expect.element(region("Accounts")).toMatchTextContent(/Travel Card.*Out-€33/);
  });

  describe("an account without a display currency", () => {
    const wallet = () => region("Accounts").getByRole("listitem").filter({ hasText: "Wallet" });
    const withWallet = (...transactions: string[]) =>
      opened(
        [DATA, `INSERT INTO accounts VALUES ('Wallet', NULL, 'Cash', NULL)`, ...transactions].join(
          ";",
        ),
      );

    it("shows money in and out in the one currency its transactions are in", async () => {
      await withWallet(
        insert(15, "2026-10-02", "Wallet", -10, "Kiosk", "Dining out", { currency: "GBP" }),
      );

      await expect.element(wallet()).toHaveTextContent("Wallet[Cash]In£0Out-£10");
    });

    it("says when its transactions are in several currencies", async () => {
      await withWallet(
        insert(15, "2026-10-02", "Wallet", -10, "Kiosk", "Dining out", { currency: "GBP" }),
        insert(16, "2026-10-03", "Wallet", -5, "Café", "Dining out", { currency: "EUR" }),
      );

      await expect.element(wallet()).toHaveTextContent("Wallet[Cash]Multiple currencies");
    });

    it("says when it has no transactions in the period", async () => {
      await withWallet();

      await expect.element(wallet()).toHaveTextContent("Wallet[Cash]No transactions");
    });
  });

  it("shows each account's type and identifier, or just its type without one", async () => {
    await opened();

    const accounts = region("Accounts");
    await expect.element(accounts.getByText("[Card] ••3307")).toBeVisible();
    await expect.element(accounts.getByText("[Bank]", { exact: true })).toBeVisible();
  });

  it("marks every account with a bar in the field colour", async () => {
    await opened();

    const accounts = region("Accounts").getByRole("listitem");
    await expect.element(accounts.nth(0)).toBeVisible();
    const bars = accounts.all().map((account) => account.element().firstElementChild!);
    expect(bars.map((bar) => getComputedStyle(bar).backgroundColor)).toEqual(
      Array(5).fill(backgroundOf("var(--color-field)")),
    );
  });

  it("shows money in green, money out in red, and none in grey", async () => {
    await opened();

    const checking = region("Accounts").getByRole("listitem").nth(1);
    const savings = region("Accounts").getByRole("listitem").nth(4);
    await expect.element(checking).toBeVisible();
    expect(colorOf(checking.getByText("+$2,560"))).toBe(colorOfClass("text-gain"));
    expect(colorOf(checking.getByText("-$1,300"))).toBe(colorOfClass("text-danger"));
    const zeros = savings.getByText("$0").all();
    expect(zeros).toHaveLength(2);
    for (const zero of zeros) expect(colorOf(zero)).toBe(colorOfClass("text-ink-muted"));
  });

  describe("recent", () => {
    it("lists the period's latest transactions, newest first", async () => {
      await opened();

      const rows = region("Recent").getByRole("listitem");
      expect(rows.elements().map((row) => row.querySelector(".truncate")?.textContent)).toEqual([
        "Café Lumen",
        "Transfer to Savings",
        "Café Lumen",
        "SQ *KINDLING",
        "Corner Market",
        "Acme Corp Payroll",
        "Parkside Apartments",
      ]);
    });

    it("labels each with its category, account and amount", async () => {
      await opened();

      const rows = region("Recent").getByRole("listitem");
      await expect
        .element(rows.nth(0))
        .toMatchTextContent(
          /Oct 8Café LumenFood › Dining outRewards CardMarked as duplicate-\$18\.40/,
        );
      await expect.element(rows.nth(1)).toMatchTextContent(/TransferEveryday Checking-\$300\.00/);
      await expect.element(rows.nth(3)).toMatchTextContent(/UncategorizedRewards Card/);
    });

    it("shows an amount in another currency with its conversion", async () => {
      await opened(
        [
          DATA,
          insert(15, "2026-10-09", "Rewards Card", -20, "Bistro Paris", "Dining out", {
            currency: "EUR",
            conversions: { USD: -21.8 },
          }),
        ].join(";"),
      );

      await expect
        .element(region("Recent").getByRole("listitem").nth(0))
        .toMatchTextContent(/Bistro Paris.*-€20\.00-\$21\.80/);
    });

    it("links to all transactions", async () => {
      await opened();

      await expect
        .element(region("Recent").getByRole("link", { name: "All transactions →" }))
        .toHaveAttribute("href", "/transactions");
    });
  });

  it("charts income and spending for the last 8 months, marking the period's", async () => {
    await opened();

    const months = region("Income vs. spending").getByRole("listitem");
    expect(months.elements()).toHaveLength(8);
    await expect.element(months.nth(0)).toMatchTextContent("Mar 2026: income $0, spending $0");
    await expect
      .element(months.nth(5))
      .toMatchTextContent("Aug 2026: income $2,560, spending $1,240");
    await expect.element(months.nth(6)).toMatchTextContent("Sep 2026: income $0, spending $1,550");
    await expect
      .element(months.nth(7))
      .toMatchTextContent("Oct 2026: income $2,560, spending $1,397 (in the selected period)");
  });

  it("notes the currency amounts are in", async () => {
    await opened();

    await expect
      .element(page.getByText(/^Decrypted locally/))
      .toHaveTextContent(
        "Decrypted locally · last import Oct 7, 2026 · amounts in USD, converted where noted",
      );
  });

  describe("choosing a currency", () => {
    const currency = () => region("Spent").getByRole("combobox", { name: "Currency" });

    it("lists the currencies on the Spent card, the most used first, starting on it", async () => {
      await opened();

      await expect.element(currency()).toHaveValue("USD");
      expect(
        currency()
          .getByRole("option")
          .elements()
          .map((option) => option.textContent),
      ).toEqual(["USD", "EUR", "INR"]);
    });

    it("shows the transactions of the currency picked, in it", async () => {
      await opened(
        [
          DATA,
          insert(15, "2026-10-02", "Travel Card", -10, "Airport Taxi", "Dining out", {
            conversions: { EUR: -9.2 },
          }),
        ].join(";"),
      );

      await userEvent.selectOptions(currency(), "EUR");

      // Café Sol's 24, and Airport Taxi's 9.20 converted.
      await expect.element(region("Spent")).toMatchTextContent(/SPENT · OCTOBER\s*€33/i);
      const recent = region("Recent").getByRole("listitem");
      await expect.element(recent.nth(0)).toMatchTextContent(/Café Sol.*-€24\.00$/);
      await expect.element(recent.nth(1)).toMatchTextContent(/Airport Taxi.*-\$10\.00-€9\.20$/);
      expect(recent.elements()).toHaveLength(2);
      await expect
        .element(page.getByText(/^Decrypted locally/))
        .toMatchTextContent("amounts in EUR, converted where noted");
    });

    it("shows the currency picked while its overview loads", async () => {
      await opened();
      const load = holdNext(
        "query",
        (_sql, bind) => (bind as { $display?: string } | undefined)?.$display === "EUR",
      );

      await userEvent.selectOptions(currency(), "EUR");

      await expect.element(currency()).toHaveValue("EUR");
      // Still the USD overview: it's loading.
      await expect.element(region("Spent")).toMatchTextContent("$1,397");
      await load.release();
      await expect.element(region("Spent")).toMatchTextContent("€24");
      await expect.element(currency()).toHaveValue("EUR");
    });

    it("keeps the currency picked for another period", async () => {
      await opened();
      await userEvent.selectOptions(currency(), "EUR");
      await expect.element(region("Spent")).toMatchTextContent("€24");

      await userEvent.click(page.getByRole("button", { name: "Last month" }));

      await expect.element(region("Spent")).toMatchTextContent(/SPENT · SEPTEMBER\s*€0/i);
      await expect.element(currency()).toHaveValue("EUR");
    });

    it("is there when there's nothing to compare with", async () => {
      await opened();

      await userEvent.click(page.getByRole("button", { name: "All" }));

      await expect.element(region("Spent")).toMatchTextContent(/SPENT · ALL TIME/i);
      await expect.element(currency()).toHaveValue("USD");
    });

    it("goes back to the most used once the one picked has no amounts", async () => {
      await opened();
      await userEvent.selectOptions(currency(), "INR");
      await expect.element(region("Spent")).toMatchTextContent("₹5,000");
      await savedElsewhere("DELETE FROM transactions WHERE currency = 'INR'");

      document.dispatchEvent(new Event("visibilitychange"));

      await expect.element(region("Spent")).toMatchTextContent("$1,397");
      await expect.element(currency()).toHaveValue("USD");
    });
  });

  describe("choosing a period", () => {
    it("shows last month instead", async () => {
      await opened();

      await userEvent.click(page.getByRole("button", { name: "Last month" }));

      await expect
        .element(page.getByRole("heading", { level: 1 }))
        .toMatchTextContent("September 2026");
      await expect.element(region("Spent")).toMatchTextContent(/SPENT · SEPTEMBER\s*\$1,550/i);
      // Against August's 1,240.
      await expect.element(region("Spent")).toMatchTextContent("up 25%vs August");
      await expect
        .element(page.getByRole("button", { name: "Last month" }))
        .toHaveAttribute("aria-pressed", "true");
    });

    describe("the pill", () => {
      /** Picks last month, the pill having been under this month's button. */
      async function pickLastMonth() {
        await opened();
        const group = page.getByRole("group", { name: "Choose period" });
        const pill = group.element().querySelector(":scope > [aria-hidden]")!;
        const button = (name: string) => group.getByRole("button", { name });
        expect(pill.getBoundingClientRect().toJSON()).toEqual(rect(button("This month")).toJSON());

        await userEvent.click(button("Last month"));

        await expect.element(button("Last month")).toHaveAttribute("aria-pressed", "true");
        return { pill, lastMonth: button("Last month") };
      }

      it("goes under the period picked", async () => {
        const { pill, lastMonth } = await pickLastMonth();

        await expect
          .poll(() => pill.getBoundingClientRect().toJSON())
          .toEqual(rect(lastMonth).toJSON());
      });

      // Firefox moves it straight there, as it doesn't animate a change of anchor.
      itFailsInFirefox("slides there", async () => {
        const { pill } = await pickLastMonth();

        const sliding = pill.getAnimations() as CSSTransition[];
        expect(sliding.map(({ transitionProperty }) => transitionProperty)).toContain("left");
      });
    });

    it("doesn't let the periods' labels be selected", async () => {
      await opened();

      getSelection()!.selectAllChildren(
        page.getByRole("group", { name: "Choose period" }).element(),
      );

      expect(getSelection()!.toString()).toBe("");
    });

    it("shows everything, with nothing to compare", async () => {
      await opened();

      await userEvent.click(page.getByRole("button", { name: "All" }));

      await expect
        .element(page.getByRole("heading", { level: 1 }))
        .toMatchTextContent(range("Aug – Oct 2026"));
      await expect.element(region("Spent")).toMatchTextContent(/SPENT · ALL TIME\s*\$4,187/i);
      await expect.element(region("Spent")).not.toMatchTextContent("vs");
    });

    it("starts a custom range from the period shown, and changes it", async () => {
      await opened();

      await userEvent.click(page.getByRole("button", { name: "Custom" }));
      const from = page.getByLabelText("From").shown();
      await expect.element(from).toHaveValue("2026-10-01");
      await expect.element(page.getByLabelText("To").shown()).toHaveValue("2026-10-31");

      await userEvent.fill(from, "2026-09-01");

      await expect
        .element(page.getByRole("heading", { level: 1 }))
        .toMatchTextContent(range("Sep 1 – Oct 31, 2026"));
      await expect.element(region("Spent")).toMatchTextContent(/\$2,947/);
    });

    it("edits a custom range's dates where the heading was", async () => {
      await opened();
      const heading = rect(page.getByRole("heading", { level: 1 }));

      await userEvent.click(page.getByRole("button", { name: "Custom" }));

      const from = rect(page.getByLabelText("From").shown());
      const to = rect(page.getByLabelText("To").shown());
      expect(from.left).toBe(heading.left);
      expect(to.top).toBe(from.top);
      expect(to.left).toBeGreaterThan(from.right);
    });

    // On a phone the dates take two lines, so the page moves there.
    it("doesn't move the page when switching to and from a custom range", async () => {
      await opened();
      const before = rect(region("Spent")).top;

      await userEvent.click(page.getByRole("button", { name: "Custom" }));
      await expect.element(page.getByLabelText("From").shown()).toBeVisible();
      expect(rect(region("Spent")).top).toBe(before);

      await userEvent.click(page.getByRole("button", { name: "This month" }));
      await expect.element(page.getByLabelText("From").shown()).not.toBeInTheDocument();
      expect(rect(region("Spent")).top).toBe(before);
    });

    it("goes back to the heading for a preset", async () => {
      await opened();
      await userEvent.click(page.getByRole("button", { name: "Custom" }));
      await expect.element(page.getByLabelText("From").shown()).toBeVisible();

      await userEvent.click(page.getByRole("button", { name: "Last month" }));

      expect(page.getByLabelText("From").shown().query()).toBeNull();
      await expect
        .element(page.getByRole("heading", { level: 1 }))
        .toMatchTextContent("September 2026");
    });

    describe("on a narrow screen", () => {
      const dropdown = () => page.getByRole("combobox", { name: "Choose period" });

      it("is a dropdown", async () => {
        await page.viewport(767, 1000);
        await opened();

        await expect.element(dropdown()).toHaveValue("this-month");
        expect(page.getByRole("group", { name: "Choose period" }).query()).toBeNull();

        await userEvent.selectOptions(dropdown(), "Last month");

        await expect
          .element(page.getByRole("heading", { level: 1 }))
          .toMatchTextContent("September 2026");
      });

      it("starts a custom range from the period shown", async () => {
        await page.viewport(390, 1000);
        await opened();

        await userEvent.selectOptions(dropdown(), "Custom");

        await expect.element(page.getByLabelText("From")).toHaveValue("2026-10-01");
        await expect.element(page.getByLabelText("To")).toHaveValue("2026-10-31");
      });
    });

    it("is buttons in one row from 768px", async () => {
      await page.viewport(768, 1000);
      await opened();

      const buttons = page.getByRole("group", { name: "Choose period" }).getByRole("button");
      await expect.element(buttons.first()).toBeVisible();
      expect(
        new Set(buttons.elements().map((button) => button.getBoundingClientRect().top)).size,
      ).toBe(1);
      expect(page.getByRole("combobox", { name: "Choose period" }).query()).toBeNull();
    });
  });

  describe("layout", () => {
    const top = (name: string) => rect(region(name)).top;

    it("stacks two columns independently on a wide screen", async () => {
      await opened();
      await expect.element(region("Income vs. spending")).toBeVisible();

      const where = rect(region("Where it went"));
      const recent = rect(region("Recent"));
      const cashFlow = rect(region("Cash flow"));
      const chart = rect(region("Income vs. spending"));
      const accounts = rect(region("Accounts"));
      const transactions = rect(region("At a glance"));
      // Recent in the wide column under Where it went, the chart in the narrow one.
      expect(recent.left).toBe(where.left);
      expect(recent.top).toBeGreaterThan(where.bottom);
      expect(chart.left).toBe(cashFlow.left);
      expect(chart.width).toBeLessThan(recent.width);
      // Each straight after the one before, however tall the cards beside them.
      expect(chart.top - cashFlow.bottom).toBe(16);
      expect(accounts.top - chart.bottom).toBe(16);
      expect(transactions.top - accounts.bottom).toBe(16);
    });

    it("stops growing at 1280px on a very wide screen, in the middle", async () => {
      await page.viewport(1920, 1000);
      await opened();
      await expect.element(region("Income vs. spending")).toBeVisible();

      // The cards span 1280px less the 32px padding each side.
      const left = rect(region("Spent")).left;
      const right = rect(region("Cash flow")).right;
      expect(right - left).toBe(1280 - 2 * 32);
      expect(left).toBe(pageWidth() - right);
    });

    it("interleaves the columns on a phone, within the screen", async () => {
      await page.viewport(390, 900);
      await opened();
      await expect.element(region("Income vs. spending")).toBeInTheDocument();

      const order = [
        "Spent",
        "Cash flow",
        "Income vs. spending",
        "Where it went",
        "Accounts",
        "Recent",
        "At a glance",
      ];
      const tops = order.map(top);
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
      expect(document.documentElement.scrollWidth).toBe(390);
    });
  });

  it("shows a newer version saved elsewhere", async () => {
    await opened();
    await expect.element(region("Spent")).toMatchTextContent("$1,397");
    await savedElsewhere("DELETE FROM transactions WHERE category = 'Rent'");

    await expect.element(region("Spent")).toMatchTextContent("$97");
  });
});

describe("the overview's skeleton", () => {
  /** What the skeleton says it waits for: screen readers hear it in place of its cards. */
  const status = () =>
    page.getByRole("status").filter({ hasText: /^(Opening your database|Loading overview)…$/ });
  /** The skeleton's page of cards, after its status. */
  const skeleton = () => status().element().nextElementSibling as HTMLElement;
  /** The skeleton's lime card (Spent's) and violet card (Cash flow's). */
  const skeletonCard = (color: "lime" | "violet") =>
    [...skeleton().querySelectorAll<HTMLElement>("div")].find(
      (card) => getComputedStyle(card).backgroundColor === backgroundOf(`var(--color-${color})`),
    )!;
  /** A placeholder in the skeleton, with its shimmer. */
  const placeholder = () => skeleton().querySelector<HTMLElement>("span")!;
  /** Holds the overview's read until it's released. */
  const holdOverview = () =>
    holdNext(
      "query",
      (_sql, bind) => (bind as { $display?: string } | undefined)?.$display !== undefined,
    );

  it("shows the cards in their colours, with nothing in them yet, while the database opens", async () => {
    await loggedIn(await storedDatabase(DATA));
    vi.mocked(downloadDatabase).mockReturnValue(new Promise(() => {}));
    await renderApp("/");

    await expect.element(status()).toHaveTextContent("Opening your database…");
    expect(skeleton().getAttribute("aria-hidden")).toBe("true");
    expect(skeletonCard("lime")).toBeDefined();
    expect(skeletonCard("violet")).toBeDefined();
    expect(skeleton().textContent).toBe("");
  });

  it("shows while the overview's read, a highlight racing across each placeholder", async () => {
    const load = holdOverview();
    await loggedIn(await storedDatabase(DATA));
    await renderApp("/");

    await expect.element(status()).toHaveTextContent("Loading overview…");
    expect(getComputedStyle(placeholder(), "::after").animationName).toBe("shimmer");
    await load.release();
    await expect.element(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  /** Where the band is across the skeleton, as `bone`'s copy of it has it (see OverviewSkeleton's Bone). */
  const bandAt = (bone: HTMLElement) =>
    new DOMMatrix(getComputedStyle(bone, "::after").transform).m41 +
    parseFloat(bone.style.getPropertyValue("--bone-left"));
  /** Its placeholders, apart from its status. */
  const bones = () => [...skeleton().querySelectorAll<HTMLElement>("span")];

  it("races one band across the whole skeleton, each placeholder showing its slice", async () => {
    const load = holdOverview();
    await loggedIn(await storedDatabase(DATA));
    await renderApp("/");
    await expect.element(status()).toHaveTextContent("Loading overview…");

    // At one moment, every placeholder's copy is where the others' are.
    const at = bones().map(bandAt);
    expect(new Set(at.map(Math.round)).size).toBe(1);
    // Placeholders further across are further along their own way.
    const lefts = bones().map((bone) => parseFloat(bone.style.getPropertyValue("--bone-left")));
    expect(Math.max(...lefts)).toBeGreaterThan(500);
    await load.release();
  });

  it("follows its placeholders as the width changes the layout", async () => {
    const load = holdOverview();
    await loggedIn(await storedDatabase(DATA));
    await renderApp("/");
    await expect.element(status()).toHaveTextContent("Loading overview…");
    const violet = () => skeletonCard("violet").querySelector<HTMLElement>("span")!;
    const left = () => parseFloat(violet().style.getPropertyValue("--bone-left"));
    const before = left();

    // One column: the violet card goes under the lime one, at its left.
    await page.viewport(600, 1000);

    await expect.poll(left).not.toBe(before);
    const skeletonLeft = skeleton().getBoundingClientRect().left;
    expect(left()).toBeCloseTo(violet().getBoundingClientRect().left - skeletonLeft, 0);
    await load.release();
  });

  it("has its cards where the overview's come in", async () => {
    const load = holdOverview();
    await loggedIn(await storedDatabase(DATA));
    await renderApp("/");
    await expect.element(status()).toHaveTextContent("Loading overview…");
    const lime = skeletonCard("lime").getBoundingClientRect();
    const violet = skeletonCard("violet").getBoundingClientRect();

    await load.release();

    await expect.element(region("Spent")).toBeVisible();
    const spent = region("Spent").element().getBoundingClientRect();
    expect([spent.left, spent.top, spent.width]).toEqual([lime.left, lime.top, lime.width]);
    // Not by its text: the transactions page, rendered hidden, can have a "Money in" too.
    const flow = document.querySelector("section.bg-violet")!.getBoundingClientRect();
    expect([flow.left, flow.top, flow.width]).toEqual([violet.left, violet.top, violet.width]);
  });

  it("fades out as the overview fades in over it, then is gone", async () => {
    const load = holdOverview();
    await loggedIn(await storedDatabase(DATA));
    await renderApp("/");
    await expect.element(status()).toBeInTheDocument();

    await load.release();

    await expect.element(region("Spent")).toBeVisible();
    const content = region("Spent").element().closest(".animate-fade-in")!;
    expect(getComputedStyle(content).animationName).toBe("fade-in");
    // Over the overview until it's faded, and not heard meanwhile.
    expect(status().query()).toBeNull();
    expect(document.querySelector(".animate-fade-out")).not.toBeNull();
    await expect.poll(() => document.querySelector(".animate-fade-out")).toBeNull();
  });

  it("is still, and goes at once, under reduced motion", async () => {
    await preferReducedMotion();
    const load = holdOverview();
    await loggedIn(await storedDatabase(DATA));
    await renderApp("/");
    await expect.element(status()).toBeInTheDocument();
    expect(getComputedStyle(placeholder(), "::after").display).toBe("none");

    await load.release();

    await expect.element(region("Spent")).toBeVisible();
    const fading = document.querySelector(".animate-fade-out");
    expect(fading === null || getComputedStyle(fading).display === "none").toBe(true);
    const content = region("Spent").element().closest(".animate-fade-in")!;
    expect(getComputedStyle(content).animationName).toBe("none");
  });
});
