import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import type { CategoryParent } from "../../db/queries/overview.ts";
import type { ListedTransaction } from "../../db/queries/transactions.ts";
import { ColumnMenu, TableMenu } from "./ColumnMenus.tsx";
import TransactionsTable, { type TransactionChange } from "./TransactionsTable.tsx";
import { DEFAULT_VIEW, filterValues, flowView, type TransactionsView } from "./view.ts";

// A fixed today; faking Date itself stops expect.element's retries.
vi.mock("../../lib/period.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/period.ts")>()),
  today: () => "2026-10-18",
}));

const ACCOUNTS = ["Card", "Checking", "Savings"];
const CATEGORIES: CategoryParent[] = [
  { name: "Dining out", parent: "Food" },
  { name: "Food", parent: null },
  { name: "Groceries", parent: "Food" },
  { name: "Rent", parent: null },
];

let count = 0;
function transaction(overrides: Partial<ListedTransaction> = {}): ListedTransaction {
  count++;
  return {
    id: `t${count}`,
    timestamp: null,
    sort_key: count,
    naive_date: "2026-10-10",
    account_name: "Checking",
    counterparty: `Shop ${count}`,
    category: "Groceries",
    amount: -100,
    decimals: 2,
    currency: "USD",
    remarks: null,
    transfer_account: null,
    duplicate_of: null,
    conversions: {},
    ...overrides,
  };
}

/** The view the menus last set, and the one the table starts from. */
let view: TransactionsView;
let onCommit: (changes: TransactionChange[]) => void;
let onExportDatabase: () => void;
let onExportCsv: () => void;

beforeEach(async () => {
  count = 0;
  view = DEFAULT_VIEW;
  onCommit = vi.fn();
  onExportDatabase = vi.fn();
  onExportCsv = vi.fn();
  await page.viewport(1280, 800);
});

/** The table, with its header menus setting a view (which, unlike the page, it doesn't apply). */
function Table({
  rows,
  categories = CATEGORIES,
}: {
  rows: ListedTransaction[];
  categories?: CategoryParent[];
}) {
  const [current, setCurrent] = useState(view);
  const names = {
    accounts: ACCOUNTS.map((name) => ({ name, display_currency: null })),
    categories: categories.map(({ name }) => name),
  };
  const onViewChange = (next: TransactionsView) => {
    view = next;
    setCurrent(next);
  };
  return (
    <TransactionsTable
      rows={rows}
      rowNumbers={rows.map((_, index) => index + 1)}
      maxRowNumber={rows.length}
      categories={names.categories}
      accounts={ACCOUNTS}
      currencies={[]}
      onCommit={onCommit}
      lastUndoOrRedo={null}
      onUndoOrRedo={() => {}}
      menus={{
        sort: current.sort,
        render: (column, header) => (
          <ColumnMenu
            column={column}
            header={header}
            view={current}
            onViewChange={onViewChange}
            accounts={ACCOUNTS}
            categories={categories}
            values={filterValues(rows, names)}
          />
        ),
        corner: (header) => (
          <TableMenu
            header={header}
            view={current}
            onViewChange={onViewChange}
            onExportDatabase={onExportDatabase}
            onExportCsv={onExportCsv}
          />
        ),
      }}
    />
  );
}

const renderTable = (rows = [transaction(), transaction()]) => render(<Table rows={rows} />);

const header = (name: string) => page.getByRole("columnheader", { name: new RegExp(name) });
const headerButton = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) });
const menu = (name: string) => page.getByRole("dialog", { name: new RegExp(`^${name}`) });
const radio = (name: string) => page.getByRole("radio", { name: new RegExp(`^${name}`) });
const checkbox = (name: string) => page.getByRole("checkbox", { name: new RegExp(`^${name}`) });
const grid = () => page.getByRole("grid");
const active = () =>
  document.getElementById(grid().element().getAttribute("aria-activedescendant") ?? "");
/** The checkboxes' names in the open menu, in order. */
const checkboxes = () =>
  page
    .getByRole("checkbox")
    .elements()
    .map((box) => box.closest("label")!.querySelector(".truncate")!.textContent);

async function open(name: string) {
  await userEvent.click(headerButton(name));
  await expect.element(menu(name)).toBeVisible();
}

describe("opening and closing", () => {
  it("opens a header's menu when it's pressed, focusing the menu", async () => {
    await renderTable();

    await userEvent.click(headerButton("Date"));

    await expect.element(menu("Date")).toBeVisible();
    await expect.element(menu("Date")).toHaveFocus();
  });

  it("moves through a menu opened by pointer with Tab", async () => {
    await renderTable();
    await open("Date");

    await userEvent.keyboard("{Tab}");

    await expect.element(radio("Recent transactions first")).toHaveFocus();
  });

  it("closes it with Escape, back on the header with the grid focused", async () => {
    await renderTable();
    await open("Date");

    await userEvent.keyboard("{Escape}");

    await expect.element(menu("Date")).not.toBeInTheDocument();
    await expect.element(grid()).toHaveFocus();
    expect(active()).toBe(header("Date").element());
  });

  it("opens one menu at a time", async () => {
    await renderTable();
    await open("Date");

    await open("Account");

    await expect.element(menu("Date")).not.toBeInTheDocument();
  });

  it("opens the active header's menu with Enter, from the first row, on its current choice", async () => {
    await renderTable();
    await userEvent.click(page.getByRole("row").nth(1).getByRole("gridcell").first());
    await userEvent.keyboard("{ArrowUp}{Enter}");

    await expect.element(menu("Date")).toBeVisible();
    await expect.element(radio("Recent transactions first")).toHaveFocus();
  });

  it("opens it with Alt+Down, and Space", async () => {
    await renderTable();
    await userEvent.click(page.getByText("Shop 1", { exact: true }));
    await userEvent.keyboard("{ArrowUp}{Alt>}{ArrowDown}{/Alt}");
    await expect.element(menu("Counterparty")).toBeVisible();
    await userEvent.keyboard("{Escape}{ArrowRight} ");

    await expect.element(menu("Category")).toBeVisible();
  });

  it("saves an edit when a header is pressed", async () => {
    await renderTable();
    await userEvent.dblClick(page.getByText("Shop 2", { exact: true }));
    await page.getByRole("textbox").fill("Corner Shop");

    await userEvent.click(headerButton("Date"));

    expect(onCommit).toHaveBeenCalledWith([
      // Shop 2 is t2: they count up together.
      { id: "t2", field: "counterparty", patch: { counterparty: "Corner Shop" } },
    ]);
  });
});

describe("keys in a menu", () => {
  /** Opens the date menu from the keyboard, focusing its sort. */
  async function openDates() {
    await renderTable();
    await userEvent.click(page.getByText("Shop 1", { exact: true }));
    await userEvent.keyboard("{ArrowUp}{Home}{Enter}");
    await expect.element(radio("Recent transactions first")).toHaveFocus();
  }

  it("moves through every choice with Up and Down, across the groups, without picking", async () => {
    await openDates();

    await userEvent.keyboard("{ArrowDown}");
    await expect.element(radio("Oldest transactions first")).toHaveFocus();
    await expect.element(radio("Oldest transactions first")).not.toBeChecked();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(radio("Show all")).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    await expect.element(radio("Recent transactions first")).toHaveFocus();

    expect(view).toBe(DEFAULT_VIEW);
  });

  it("takes keys pressed straight after opening it", async () => {
    await renderTable();
    await userEvent.click(page.getByText("Shop 1", { exact: true }));

    await userEvent.keyboard("{ArrowUp}{Home}{Enter}{ArrowDown}{ArrowDown}");

    await expect.element(radio("Show all")).toHaveFocus();
  });

  it("goes to the first and last choice with Home and End", async () => {
    await openDates();

    await userEvent.keyboard("{End}");
    await expect.element(radio("Custom range")).toHaveFocus();
    await userEvent.keyboard("{Home}");
    await expect.element(radio("Recent transactions first")).toHaveFocus();
  });

  it("doesn't pick the choice beside with Left or Right", async () => {
    await openDates();

    await userEvent.keyboard("{ArrowRight}{ArrowLeft}");

    await expect.element(radio("Recent transactions first")).toHaveFocus();
    expect(view).toBe(DEFAULT_VIEW);
  });

  it("picks with Space, staying open", async () => {
    await openDates();

    await userEvent.keyboard("{ArrowDown} ");

    expect(view.sort).toEqual({ column: "date", direction: "ascending" });
    await expect.element(menu("Date")).toBeVisible();
  });

  it("toggles a checkbox with Space", async () => {
    await renderTable();
    await open("Account");

    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown} ");

    await expect.element(checkbox("Card")).toHaveFocus();
    expect(view.hiddenAccounts).toEqual(new Set(["Card"]));
  });

  it("closes with Enter, going on to the column's first cell", async () => {
    await openDates();
    await userEvent.keyboard("{ArrowDown} ");

    await userEvent.keyboard("{Enter}");

    await expect.element(menu("Date")).not.toBeInTheDocument();
    await expect.element(grid()).toHaveFocus();
    expect(active()).toBe(page.getByRole("row").nth(1).getByRole("gridcell").first().element());
    expect(view.sort.direction).toBe("ascending");
  });

  it("moves into a menu opened by pointer with Down", async () => {
    await renderTable();
    await open("Date");

    await userEvent.keyboard("{ArrowDown}");

    await expect.element(radio("Recent transactions first")).toHaveFocus();
  });

  it("leaves a custom range's date its own arrow keys", async () => {
    await renderTable();
    await open("Date");
    await userEvent.click(radio("Custom range"));
    const from = page.getByLabelText("From");
    (from.element() as HTMLInputElement).focus();
    await expect.element(from).toHaveFocus();

    await userEvent.keyboard("{ArrowDown}");

    await expect.element(from).toHaveFocus();
  });
});

describe("the header", () => {
  it("shows which way its column sorts", async () => {
    await renderTable();
    await expect.element(header("Date")).toHaveAttribute("aria-sort", "descending");

    await open("Account");
    await userEvent.click(radio("Z to A"));

    await expect.element(header("Account")).toHaveAttribute("aria-sort", "descending");
    await expect.element(header("Date")).not.toHaveAttribute("aria-sort");
  });

  it("says when its column filters", async () => {
    await renderTable();
    await open("Date");

    await userEvent.click(radio("This month"));
    await userEvent.keyboard("{Escape}");

    await expect.element(headerButton("Date")).toHaveAccessibleName("Date (filtered)");
  });

  it("labels every column in the same colour, sorting and filtering or not", async () => {
    await renderTable();
    // Date sorts the transactions already.
    await open("Date");
    await userEvent.click(radio("This month"));
    await userEvent.keyboard("{Escape}");

    const colorOf = (name: string) => getComputedStyle(headerButton(name).element()).color;
    expect(colorOf("Date")).toBe(colorOf("Account"));
  });
});

describe("the date menu", () => {
  it("sorts the oldest first", async () => {
    await renderTable();
    await open("Date");

    await userEvent.click(radio("Oldest transactions first"));

    expect(view.sort).toEqual({ column: "date", direction: "ascending" });
  });

  it("shows every date until a period is picked", async () => {
    await renderTable();
    await open("Date");
    await expect.element(radio("Show all")).toBeChecked();

    await userEvent.click(radio("Last 3 months"));

    expect(view.dates).toEqual({ kind: "last-3-months" });
  });

  it("shows the months each period covers", async () => {
    await renderTable();
    await open("Date");

    await expect.element(radio("Last 3 months")).toHaveAccessibleName(/Aug\s*–\s*Oct 2026$/);
    await expect.element(radio("Last 12 months")).toHaveAccessibleName(/Nov 2025\s*–\s*Oct 2026$/);
    await expect.element(radio("This month")).toHaveAccessibleName(/October 2026$/);
    await expect.element(radio("Last month")).toHaveAccessibleName(/September 2026$/);
  });

  it("starts a custom range from the period picked, and edits its dates", async () => {
    await renderTable();
    await open("Date");
    await userEvent.click(radio("Last month"));

    await userEvent.click(radio("Custom range"));
    expect(view.dates).toEqual({ kind: "custom", from: "2026-09-01", to: "2026-09-30" });
    await page.getByLabelText("From").fill("2026-08-15");

    expect(view.dates).toEqual({ kind: "custom", from: "2026-08-15", to: "2026-09-30" });
  });

  it("starts a custom range from this month when every date was shown", async () => {
    await renderTable();
    await open("Date");

    await userEvent.click(radio("Custom range"));

    expect(view.dates).toEqual({ kind: "custom", from: "2026-10-01", to: "2026-10-31" });
  });

  it("outlines a custom range's date while it's focused", async () => {
    await renderTable();
    await open("Date");
    await userEvent.click(radio("Custom range"));

    for (const name of ["From", "To"]) {
      const date = page.getByLabelText(name);
      (date.element() as HTMLInputElement).focus();
      await expect.element(date).toHaveFocus();
      expect(getComputedStyle(date.element()).outlineStyle).toBe("solid");
    }
  });
});

describe("the account menu", () => {
  it("lists every account, checked, under All accounts", async () => {
    await renderTable();

    await open("Account");

    expect(checkboxes()).toEqual(["All accounts", ...ACCOUNTS]);
    for (const name of ["All accounts", ...ACCOUNTS])
      await expect.element(checkbox(name)).toBeChecked();
  });

  it("hides an account unchecked, and shows All accounts partly checked", async () => {
    await renderTable();
    await open("Account");

    await userEvent.click(checkbox("Savings"));

    expect(view.hiddenAccounts).toEqual(new Set(["Savings"]));
    await expect.element(checkbox("All accounts")).toBePartiallyChecked();
    await expect.element(checkbox("All accounts")).toHaveAccessibleName(/2 of 3$/);
  });

  it("unchecks every account from All accounts, and checks them all again", async () => {
    await renderTable();
    await open("Account");

    await userEvent.click(checkbox("All accounts"));
    expect(view.hiddenAccounts).toEqual(new Set(ACCOUNTS));
    await expect.element(checkbox("Card")).not.toBeChecked();

    await userEvent.click(checkbox("All accounts"));
    expect(view.hiddenAccounts).toEqual(new Set());
  });

  it("checks every account from All accounts when some are unchecked", async () => {
    await renderTable();
    await open("Account");
    await userEvent.click(checkbox("Savings"));

    await userEvent.click(checkbox("All accounts"));

    expect(view.hiddenAccounts).toEqual(new Set());
  });

  it("keeps its width as the count comes and goes", async () => {
    await renderTable();
    await open("Account");
    const width = () => menu("Account").element().getBoundingClientRect().width;
    const before = width();

    await userEvent.click(checkbox("Savings"));

    expect(width()).toBe(before);
  });

  it("sorts A to Z", async () => {
    await renderTable();
    await open("Account");

    await userEvent.click(radio("A to Z"));

    expect(view.sort).toEqual({ column: "account", direction: "ascending" });
  });
});

describe("picking the choice that's already picked", () => {
  it("sets the sort again, for the page to sort again by", async () => {
    await renderTable();
    await open("Account");
    await userEvent.click(radio("A to Z"));
    const first = view.sort;

    await userEvent.click(radio("A to Z"));

    expect(view.sort).toEqual({ column: "account", direction: "ascending" });
    expect(view.sort).not.toBe(first);
    await expect.element(radio("A to Z")).toBeChecked();
  });

  it("sets the date's sort again, which is the one it starts with", async () => {
    await renderTable();
    await open("Date");

    await userEvent.click(radio("Recent transactions first"));

    expect(view).not.toBe(DEFAULT_VIEW);
    expect(view.sort).toEqual(DEFAULT_VIEW.sort);
    expect(view.sort).not.toBe(DEFAULT_VIEW.sort);
  });

  it("sets it again with Space", async () => {
    await renderTable();
    await open("Account");
    // Picked from the keyboard too: WebKit doesn't focus a radio a click picks.
    await userEvent.keyboard("{ArrowDown} ");
    await expect.element(radio("A to Z")).toHaveFocus();
    const first = view.sort;
    expect(first).toEqual({ column: "account", direction: "ascending" });

    await userEvent.keyboard(" ");

    expect(view.sort).toEqual(first);
    expect(view.sort).not.toBe(first);
  });

  it("sets it again when its label is pressed", async () => {
    await renderTable();
    await open("Account");
    await userEvent.click(menu("Account").getByText("A to Z", { exact: true }));
    const first = view.sort;

    await userEvent.click(menu("Account").getByText("A to Z", { exact: true }));

    expect(view.sort).toEqual({ column: "account", direction: "ascending" });
    expect(view.sort).not.toBe(first);
  });

  it("sets it once for a choice that wasn't picked", async () => {
    await renderTable();
    await open("Account");
    const changes: TransactionsView[] = [];
    const before = view;

    await userEvent.click(radio("Z to A"));
    if (view !== before) changes.push(view);
    const after = view;
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Neither the click nor the change after it set it a second time.
    expect(view).toBe(after);
    expect(changes).toHaveLength(1);
  });
});

describe("the counterparty menu", () => {
  it("sorts, and has no list to filter by", async () => {
    await renderTable();
    await open("Counterparty");

    await userEvent.click(radio("Z to A"));

    expect(view.sort).toEqual({ column: "counterparty", direction: "descending" });
    expect(page.getByRole("checkbox").query()).toBeNull();
  });
});

describe("the category menu", () => {
  it("lists each category's subcategories under it", async () => {
    await renderTable();

    await open("Category");

    expect(checkboxes()).toEqual(["All categories", "Food", "Dining out", "Groceries", "Rent"]);
  });

  it("lists (no category) when a transaction has none", async () => {
    await renderTable([transaction({ category: null })]);

    await open("Category");

    expect(checkboxes().at(-1)).toBe("(no category)");
    await userEvent.click(checkbox("\\(no category\\)"));
    expect(view.hiddenCategories).toEqual(new Set([null]));
  });

  it("lists (no subcategory) under a category a transaction is set to itself", async () => {
    await renderTable([transaction({ category: "food" })]);

    await open("Category");

    expect(checkboxes()).toEqual([
      "All categories",
      "Food",
      "Dining out",
      "Groceries",
      "(no subcategory)",
      "Rent",
    ]);
    await userEvent.click(checkbox("\\(no subcategory\\)"));
    expect(view.hiddenCategories).toEqual(new Set(["Food"]));
  });

  it("unchecks a category with everything under it", async () => {
    await renderTable();
    await open("Category");

    await userEvent.click(checkbox("Food"));

    expect(view.hiddenCategories).toEqual(new Set(["Food", "Dining out", "Groceries"]));
    await expect.element(checkbox("Groceries")).not.toBeChecked();
  });

  it("shows a category partly checked when some of its subcategories are", async () => {
    await renderTable();
    await open("Category");

    await userEvent.click(checkbox("Groceries"));

    await expect.element(checkbox("Food")).toBePartiallyChecked();
    await expect.element(checkbox("All categories")).toHaveAccessibleName(/2 of 3$/);
  });

  describe("a category with one item under it", () => {
    const HEALTH: CategoryParent[] = [
      { name: "Health", parent: null },
      { name: "Pharmacy", parent: "Health" },
      { name: "Rent", parent: null },
    ];

    it("is that item, named after both", async () => {
      await render(<Table rows={[transaction({ category: "Pharmacy" })]} categories={HEALTH} />);

      await open("Category");

      expect(checkboxes()).toEqual(["All categories", "Health / Pharmacy", "Rent"]);
    });

    it("unchecks both with it", async () => {
      await render(<Table rows={[transaction({ category: "Pharmacy" })]} categories={HEALTH} />);
      await open("Category");

      await userEvent.click(checkbox("Health / Pharmacy"));

      expect(view.hiddenCategories).toEqual(new Set(["Health", "Pharmacy"]));
      await expect.element(checkbox("All categories")).toHaveAccessibleName(/1 of 2$/);
    });

    it("isn't, when transactions set to the category itself are listed under it too", async () => {
      await render(<Table rows={[transaction({ category: "Health" })]} categories={HEALTH} />);

      await open("Category");

      expect(checkboxes()).toEqual([
        "All categories",
        "Health",
        "Pharmacy",
        "(no subcategory)",
        "Rent",
      ]);
    });

    it("is one item for a chain of them", async () => {
      await render(
        <Table
          rows={[transaction({ category: "Prescriptions" })]}
          categories={[...HEALTH, { name: "Prescriptions", parent: "Pharmacy" }]}
        />,
      );

      await open("Category");

      expect(checkboxes()).toEqual(["All categories", "Health / Pharmacy / Prescriptions", "Rent"]);
    });

    it("keeps the subcategories of the one under it", async () => {
      await render(
        <Table
          rows={[transaction({ category: "Prescriptions" })]}
          categories={[
            ...HEALTH,
            { name: "Prescriptions", parent: "Pharmacy" },
            { name: "Vitamins", parent: "Pharmacy" },
          ]}
        />,
      );
      await open("Category");

      expect(checkboxes()).toEqual([
        "All categories",
        "Health / Pharmacy",
        "Prescriptions",
        "Vitamins",
        "Rent",
      ]);
      await userEvent.click(checkbox("Health / Pharmacy"));
      expect(view.hiddenCategories).toEqual(
        new Set(["Health", "Pharmacy", "Prescriptions", "Vitamins"]),
      );
    });
  });

  it("sorts A to Z", async () => {
    await renderTable();
    await open("Category");

    await userEvent.click(radio("A to Z"));

    expect(view.sort).toEqual({ column: "category", direction: "ascending" });
  });
});

describe("the amount menu", () => {
  it("shows money in and out, or only one of them", async () => {
    await renderTable();
    await open("Amount");
    await expect.element(checkbox("Money in")).toBeChecked();
    await expect.element(checkbox("Money out")).toBeChecked();

    await userEvent.click(checkbox("Money in"));

    expect(view.flow).toBe("out");
    await expect.element(checkbox("Money in")).not.toBeChecked();
    await expect.element(checkbox("Money out")).toBeChecked();
    await expect.element(header("Amount")).toHaveAccessibleName(/filtered/i);

    await userEvent.click(checkbox("Money in"));

    expect(view.flow).toBe("all");
    await expect.element(checkbox("Money in")).toBeChecked();
  });

  it("checks the other when the only one checked is unchecked", async () => {
    await renderTable();
    await open("Amount");
    await userEvent.click(checkbox("Money in"));

    await userEvent.click(checkbox("Money out"));

    expect(view.flow).toBe("in");
    await expect.element(checkbox("Money in")).toBeChecked();
    await expect.element(checkbox("Money out")).not.toBeChecked();
  });

  it("checks the other from the keyboard too", async () => {
    await renderTable();
    await open("Amount");
    // Past the two sort items, as the menu's keys move through all its items.
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown} ");
    await expect.element(checkbox("Money in")).toHaveFocus();
    expect(view.flow).toBe("out");

    await userEvent.keyboard("{ArrowDown}{ }");

    expect(view.flow).toBe("in");
    await expect.element(checkbox("Money in")).toBeChecked();
    await expect.element(checkbox("Money out")).not.toBeChecked();
  });

  it("calls the group of them Cash flow, with no Show all", async () => {
    await renderTable();

    await open("Amount");

    await expect.element(menu("Amount").getByText("Cash flow", { exact: true })).toBeVisible();
    expect(menu("Amount").getByText("Filter", { exact: true }).query()).toBeNull();
    expect(menu("Amount").getByText("Show all").query()).toBeNull();
  });

  it("lists the currencies the transactions are in", async () => {
    await renderTable([transaction({ currency: "USD" }), transaction({ currency: "EUR" })]);
    await open("Amount");

    // After the cash flow's, and before what they hide by.
    expect(checkboxes()).toEqual([
      "Money in",
      "Money out",
      "All currencies",
      "EUR",
      "USD",
      "Filter by account currency instead",
    ]);
    await userEvent.click(checkbox("EUR"));

    expect(view.currencies).toEqual({ kind: "hidden", codes: new Set(["EUR"]) });
  });

  describe("showing only one currency, as from the overview's money in and out", () => {
    async function opened() {
      view = flowView("out", { kind: "all" }, "USD");
      await renderTable([
        transaction({ currency: "USD" }),
        transaction({ currency: "EUR" }),
        transaction({ currency: "GBP" }),
      ]);
      await open("Amount");
    }

    it("checks only that one", async () => {
      await opened();

      await expect.element(checkbox("USD")).toBeChecked();
      await expect.element(checkbox("EUR")).not.toBeChecked();
      await expect.element(checkbox("GBP")).not.toBeChecked();
      await expect.element(checkbox("All currencies")).toBePartiallyChecked();
      await expect.element(checkbox("Filter by account currency instead")).toBeChecked();
      await expect.element(header("Amount")).toHaveAccessibleName(/filtered/i);
    });

    it("keeps those unchecked hidden once one's checked", async () => {
      await opened();

      await userEvent.click(checkbox("GBP"));

      expect(view.currencies).toEqual({ kind: "hidden", codes: new Set(["EUR"]) });
      expect(view.currencyByAccount).toBe(true);
      await expect.element(checkbox("GBP")).toBeChecked();
    });

    it("keeps them hidden once that one's unchecked too", async () => {
      await opened();

      await userEvent.click(checkbox("USD"));

      expect(view.currencies).toEqual({
        kind: "hidden",
        codes: new Set(["EUR", "GBP", "USD"]),
      });
    });
  });

  describe("by account currency", () => {
    const byAccount = () => checkbox("Filter by account currency instead");

    async function opened() {
      await renderTable([transaction({ currency: "USD" }), transaction({ currency: "EUR" })]);
      await open("Amount");
    }

    it("can't be checked while every currency shows", async () => {
      await opened();

      await expect.element(byAccount()).toBeDisabled();
      await expect.element(byAccount()).not.toBeChecked();
    });

    it("hides by the accounts' currencies once one's hidden", async () => {
      await opened();
      await userEvent.click(checkbox("EUR"));
      await expect.element(byAccount()).toBeEnabled();

      await userEvent.click(byAccount());

      expect(view.currencyByAccount).toBe(true);
      expect(view.currencies).toEqual({ kind: "hidden", codes: new Set(["EUR"]) });
      await expect.element(byAccount()).toBeChecked();
    });

    it("goes back to the transactions' own once every currency shows again", async () => {
      await opened();
      await userEvent.click(checkbox("EUR"));
      await userEvent.click(byAccount());

      await userEvent.click(checkbox("EUR"));

      expect(view.currencyByAccount).toBe(false);
      await expect.element(byAccount()).toBeDisabled();
      await expect.element(byAccount()).not.toBeChecked();
    });

    it("goes back to them when all currencies are checked at once too", async () => {
      await opened();
      await userEvent.click(checkbox("EUR"));
      await userEvent.click(byAccount());

      await userEvent.click(checkbox("All currencies"));

      expect(view.currencies).toEqual({ kind: "hidden", codes: new Set() });
      expect(view.currencyByAccount).toBe(false);
    });

    it("is passed by from the keyboard while it can't be checked", async () => {
      await opened();

      await userEvent.keyboard("{End}");

      await expect.element(checkbox("USD")).toHaveFocus();
    });

    it("is reached from the keyboard once it can be", async () => {
      await opened();
      await userEvent.click(checkbox("EUR"));
      await menu("Amount").element().focus();

      await userEvent.keyboard("{End} ");

      await expect.element(byAccount()).toHaveFocus();
      expect(view.currencyByAccount).toBe(true);
    });
  });

  it("sorts the smallest first, or the largest", async () => {
    await renderTable();
    await open("Amount");
    await expect.element(radio("Smallest first")).not.toBeChecked();
    await expect.element(radio("Largest first")).not.toBeChecked();

    await userEvent.click(radio("Largest first"));

    expect(view.sort).toEqual({ column: "amount", direction: "descending" });
    await expect.element(radio("Largest first")).toBeChecked();
    await expect.element(header("Amount")).toHaveAttribute("aria-sort", "descending");
    await expect.element(header("Date")).not.toHaveAttribute("aria-sort");

    await userEvent.click(radio("Smallest first"));

    expect(view.sort).toEqual({ column: "amount", direction: "ascending" });
    await expect.element(header("Amount")).toHaveAttribute("aria-sort", "ascending");
  });

  it("lists the sort before its filters", async () => {
    await renderTable();

    await open("Amount");

    const names = page
      .getByRole("radio")
      .or(page.getByRole("checkbox"))
      .elements()
      .map((item) => item.closest("label")!.textContent);
    expect(names.slice(0, 4)).toEqual(["Smallest first", "Largest first", "Money in", "Money out"]);
  });

  it("keeps its filters when it sorts, and its sort when it filters", async () => {
    await renderTable();
    await open("Amount");

    await userEvent.click(checkbox("Money in"));
    await userEvent.click(radio("Largest first"));

    expect(view.flow).toBe("out");
    expect(view.sort).toEqual({ column: "amount", direction: "descending" });
    await expect.element(checkbox("Money in")).not.toBeChecked();
    await expect.element(radio("Largest first")).toBeChecked();
  });
});

describe("the remarks menu", () => {
  it("sorts, and has no list to filter by", async () => {
    await renderTable();
    await open("Remarks");

    await userEvent.click(radio("A to Z"));

    expect(view.sort).toEqual({ column: "remarks", direction: "ascending" });
    expect(page.getByRole("checkbox").query()).toBeNull();
  });
});

describe.each([
  ["Counterparty", "Filter counterparties", "counterpartyFilter"],
  ["Remarks", "Filter remarks", "remarksFilter"],
] as const)("the %s menu's filter by text", (column, label, key) => {
  const field = () => menu(column).getByRole("searchbox", { name: label });
  const toggle = (name: string) => menu(column).getByRole("button", { name });
  /** Where the caret is in the field. */
  const caret = () => (field().element() as HTMLInputElement).selectionStart;

  /** Opens the menu from the keyboard: on the column's header, from its first row. */
  async function openByKeyboard() {
    const index = column === "Counterparty" ? 2 : 5;
    await userEvent.click(page.getByRole("row").nth(1).getByRole("gridcell").nth(index));
    await userEvent.keyboard("{ArrowUp}{Enter}");
    await expect.element(menu(column)).toBeVisible();
  }

  describe("keys", () => {
    it("opens from the keyboard in the field, ready to type", async () => {
      await renderTable();

      await openByKeyboard();
      await userEvent.keyboard("corner");

      await expect.element(field()).toHaveFocus();
      expect(view[key].text).toBe("corner");
    });

    it("moves on from the field with Up and Down, as from any choice", async () => {
      await renderTable();
      await openByKeyboard();

      await userEvent.keyboard("{ArrowUp}");
      await expect.element(radio("Z to A")).toHaveFocus();
      await userEvent.keyboard("{ArrowDown}");
      await expect.element(field()).toHaveFocus();
      await userEvent.keyboard("{ArrowDown}");
      await expect.element(toggle("Match case")).toHaveFocus();
    });

    it("moves the caret with Left, Right, Home and End", async () => {
      await renderTable();
      await openByKeyboard();
      await userEvent.keyboard("corner");

      await userEvent.keyboard("{Home}");
      expect(caret()).toBe(0);
      await userEvent.keyboard("{ArrowRight}{ArrowRight}");
      expect(caret()).toBe(2);
      await userEvent.keyboard("{ArrowLeft}");
      expect(caret()).toBe(1);
      await userEvent.keyboard("{End}");
      expect(caret()).toBe(6);
      await expect.element(field()).toHaveFocus();
    });

    it("types a space, rather than picking", async () => {
      await renderTable();
      await openByKeyboard();

      await userEvent.keyboard("corner market");

      expect(view[key].text).toBe("corner market");
    });

    it("closes with Escape, keeping what's typed, back on the header", async () => {
      await renderTable();
      await openByKeyboard();
      await userEvent.keyboard("corner");

      await userEvent.keyboard("{Escape}");

      await expect.element(menu(column)).not.toBeInTheDocument();
      expect(view[key].text).toBe("corner");
      await expect.element(grid()).toHaveFocus();
      expect(active()).toBe(header(column).element());
    });

    it("closes with Enter, keeping what's typed, going on to the column's first cell", async () => {
      await renderTable();
      await openByKeyboard();
      await userEvent.keyboard("corner");

      await userEvent.keyboard("{Enter}");

      await expect.element(menu(column)).not.toBeInTheDocument();
      expect(view[key].text).toBe("corner");
      await expect.element(grid()).toHaveFocus();
    });
  });

  it("is empty at first, with matching case and a regular expression off", async () => {
    await renderTable();
    await open(column);

    await expect.element(field()).toHaveValue("");
    await expect.element(field()).toHaveAttribute("placeholder", "Contains");
    await expect.element(toggle("Match case")).toHaveAttribute("aria-pressed", "false");
    await expect.element(toggle("Use regular expression")).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps the text typed, and the toggles pressed, in the view", async () => {
    await renderTable();
    await open(column);

    await userEvent.fill(field(), "Corner");
    await userEvent.click(toggle("Match case"));
    await userEvent.click(toggle("Use regular expression"));

    expect(view[key]).toEqual({ text: "Corner", matchCase: true, regex: true });
    await expect.element(toggle("Match case")).toHaveAttribute("aria-pressed", "true");
    // The other column's is left as it is.
    const other = key === "counterpartyFilter" ? "remarksFilter" : "counterpartyFilter";
    expect(view[other]).toEqual(DEFAULT_VIEW[other]);
  });

  it("keeps focus in the field as a toggle is pressed", async () => {
    await renderTable();
    await open(column);
    await userEvent.click(field());

    await userEvent.click(toggle("Match case"));

    await expect.element(field()).toHaveFocus();
  });

  it("shows what the view has", async () => {
    view = { ...DEFAULT_VIEW, [key]: { text: "shop", matchCase: true, regex: false } };
    await renderTable();
    await open(column);

    await expect.element(field()).toHaveValue("shop");
    await expect.element(toggle("Match case")).toHaveAttribute("aria-pressed", "true");
  });

  it("says so while the regular expression can't be one", async () => {
    await renderTable();
    await open(column);
    await userEvent.click(toggle("Use regular expression"));

    await userEvent.fill(field(), "corner(");

    await expect.element(field()).toHaveAttribute("aria-invalid", "true");
    await expect.element(field()).toHaveAccessibleErrorMessage("Invalid regex");

    await userEvent.fill(field(), "corner()");

    await expect.element(field()).not.toHaveAttribute("aria-invalid");
    await expect.element(menu(column).getByText("Invalid regex")).not.toBeInTheDocument();
  });

  it("takes the text as it is without a regular expression, so it's never invalid", async () => {
    await renderTable();
    await open(column);

    await userEvent.fill(field(), "corner(");

    await expect.element(field()).not.toHaveAttribute("aria-invalid");
  });

  it("marks the header filtered while there's text to have", async () => {
    await renderTable();
    await open(column);

    await userEvent.fill(field(), "Corner");

    await expect.element(headerButton(column)).toHaveAccessibleName(`${column} (filtered)`);
  });

  it("doesn't mark the header filtered while the regular expression can't be one", async () => {
    await renderTable();
    await open(column);
    await userEvent.click(toggle("Use regular expression"));

    await userEvent.fill(field(), "corner(");

    await expect.element(headerButton(column)).toHaveAccessibleName(column);
  });

  // The menu scrolls: a tooltip inside it would have it scroll sideways, or be cut off.
  it("shows its toggles' tooltips over the menu, which doesn't scroll sideways", async () => {
    await renderTable();
    await open(column);
    const menuElement = menu(column).element();
    expect(menuElement.scrollWidth).toBe(menuElement.clientWidth);
    const regex = toggle("Use regular expression");
    const tooltip = () =>
      document.getElementById(regex.element().getAttribute("aria-labelledby")!)!;

    await regex.hover();

    await expect.poll(() => tooltip().matches(":popover-open")).toBe(true);
    await expect.poll(() => getComputedStyle(tooltip()).opacity).toBe("1");
    expect(menuElement.scrollWidth).toBe(menuElement.clientWidth);
    const box = tooltip().getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(innerWidth);
    expect(box.bottom).toBeLessThanOrEqual(regex.element().getBoundingClientRect().top);

    await field().hover();

    // Faded, it closes again.
    await expect.poll(() => tooltip().matches(":popover-open")).toBe(false);
  });
});

describe("the table menu", () => {
  const corner = () => header("Table options");
  /** Makes the corner's header active from the keyboard: Left from the first column's. */
  async function toCorner() {
    await renderTable();
    await userEvent.click(page.getByText("Shop 1", { exact: true }));
    await userEvent.keyboard("{ArrowUp}{Home}{ArrowLeft}");
    expect(active()).toBe(corner().element());
  }

  it("opens from the corner, over the row numbers", async () => {
    await renderTable();

    await open("Table options");

    const box = corner().element().getBoundingClientRect();
    const number = page.getByRole("rowheader").first().element().getBoundingClientRect();
    expect([box.left, box.right]).toEqual([number.left, number.right]);
  });

  it("hides duplicate transactions until they're checked", async () => {
    await renderTable();
    await open("Table options");
    await expect.element(checkbox("Show duplicate transactions")).not.toBeChecked();

    await userEvent.click(checkbox("Show duplicate transactions"));

    expect(view.showDuplicates).toBe(true);
    await expect.element(checkbox("Show duplicate transactions")).toBeChecked();
    await userEvent.click(checkbox("Show duplicate transactions"));
    expect(view.showDuplicates).toBe(false);
  });

  it("hides transfers until they're checked, under the duplicates", async () => {
    await renderTable();
    await open("Table options");
    await expect.element(checkbox("Show transfers")).not.toBeChecked();
    expect(
      menu("Table options")
        .getByRole("checkbox")
        .elements()
        .map((box) => box.closest("label")?.textContent),
    ).toEqual(["Show duplicate transactions", "Show transfers"]);

    await userEvent.click(checkbox("Show transfers"));

    expect(view.showTransfers).toBe(true);
    expect(view.showDuplicates).toBe(false);
    await expect.element(checkbox("Show transfers")).toBeChecked();
    await userEvent.click(checkbox("Show transfers"));
    expect(view.showTransfers).toBe(false);
  });

  it("goes down from the duplicates to the transfers, which Space toggles", async () => {
    await toCorner();

    await userEvent.keyboard("{Enter}{ArrowDown}");
    await expect.element(checkbox("Show transfers")).toHaveFocus();
    await userEvent.keyboard(" ");

    expect(view.showTransfers).toBe(true);
    expect(view.showDuplicates).toBe(false);
  });

  it("makes the corner active when it's pressed", async () => {
    await renderTable();

    await open("Table options");
    await userEvent.keyboard("{Escape}");

    await expect.element(grid()).toHaveFocus();
    expect(active()).toBe(corner().element());
  });

  it("is reached with Left from the first column's header, and stops there", async () => {
    await toCorner();

    await userEvent.keyboard("{ArrowLeft}");

    expect(active()).toBe(corner().element());
  });

  it("goes back to the first column's header with Right or Home", async () => {
    await toCorner();

    await userEvent.keyboard("{ArrowRight}");
    expect(active()).toBe(header("Date").element());
    await userEvent.keyboard("{ArrowLeft}{Home}");
    expect(active()).toBe(header("Date").element());
  });

  it("goes down to the first column's first cell", async () => {
    await toCorner();

    await userEvent.keyboard("{ArrowDown}");

    expect(active()).toBe(page.getByRole("row").nth(1).getByRole("gridcell").first().element());
  });

  it("opens with Enter, toggles with Space, and closes with Enter to the first column's first cell", async () => {
    await toCorner();

    await userEvent.keyboard("{Enter}");
    await expect.element(checkbox("Show duplicate transactions")).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(view.showDuplicates).toBe(true);
    await userEvent.keyboard("{Enter}");

    await expect.element(menu("Table options")).not.toBeInTheDocument();
    await expect.element(grid()).toHaveFocus();
    expect(active()).toBe(page.getByRole("row").nth(1).getByRole("gridcell").first().element());
  });

  const exportDatabase = () => page.getByRole("button", { name: "Export as SQLite database" });
  const exportCsv = () => page.getByRole("button", { name: "Export as CSV" });

  it("exports the database, closing the menu, with the corner still active", async () => {
    await renderTable();
    await open("Table options");

    await userEvent.click(exportDatabase());

    expect(onExportDatabase).toHaveBeenCalledOnce();
    await expect.element(menu("Table options")).not.toBeInTheDocument();
    await expect.element(grid()).toHaveFocus();
    expect(active()).toBe(corner().element());
  });

  it("reaches the export with Down, and does it with Enter, the corner still active", async () => {
    await toCorner();
    // Past the two checkboxes.
    await userEvent.keyboard("{Enter}{ArrowDown}{ArrowDown}");
    await expect.element(exportDatabase()).toHaveFocus();

    await userEvent.keyboard("{Enter}");

    expect(onExportDatabase).toHaveBeenCalledOnce();
    expect(view).toBe(DEFAULT_VIEW);
    await expect.element(menu("Table options")).not.toBeInTheDocument();
    await expect.element(grid()).toHaveFocus();
    expect(active()).toBe(corner().element());
  });

  it("outlines the export while the keyboard has it focused", async () => {
    await toCorner();

    await userEvent.keyboard("{Enter}{ArrowDown}{ArrowDown}");

    await expect.element(exportDatabase()).toHaveFocus();
    expect(getComputedStyle(exportDatabase().element()).outlineStyle).toBe("solid");
  });

  it("exports CSV last, with Space", async () => {
    await toCorner();
    await userEvent.keyboard("{Enter}{End}");
    await expect.element(exportCsv()).toHaveFocus();

    await userEvent.keyboard(" ");

    expect(onExportCsv).toHaveBeenCalledOnce();
    expect(onExportDatabase).not.toHaveBeenCalled();
    await expect.element(menu("Table options")).not.toBeInTheDocument();
  });

  it("exports CSV, closing the menu", async () => {
    await renderTable();
    await open("Table options");

    await userEvent.click(exportCsv());

    expect(onExportCsv).toHaveBeenCalledOnce();
    await expect.element(menu("Table options")).not.toBeInTheDocument();
  });
});
