import { beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  appendDatabasePart,
  downloadDatabase,
  downloadDatabasePart,
  replaceDatabase,
} from "../../api/database.ts";
import { SOURCE_HASH_SQL, transactionId } from "../../test/fixtures.ts";
import { mouse, pointIn } from "../../test/mouse.ts";
import { rect, renderApp } from "../../test/renderAuthPage.tsx";
import { loggedIn, querySaved, storedDatabase, UPLOADED } from "../../test/storedDatabase.ts";
import { canTouch, touch } from "../../test/touch.ts";
import type { Point } from "../transactions/useMouseDrag.ts";

vi.mock("../../api/database.ts", () => ({
  downloadDatabase: vi.fn(),
  downloadDatabasePart: vi.fn(),
  replaceDatabase: vi.fn(),
  appendDatabasePart: vi.fn(),
}));
vi.mock("../../api/databaseUpdates.ts", () => ({ watchDatabase: vi.fn() }));

/** A transaction on 2026-10-0`day`, set to `category`. */
const transaction = (day: number, counterparty: string, category: string) => `
  INSERT INTO transactions (sort_key, id, source, account_name, amount, currency, counterparty, category, naive_date)
    VALUES (${day}, '${transactionId(day)}', ${SOURCE_HASH_SQL}, 'Checking', -500, 'USD', '${counterparty}', '${category}', '2026-10-0${day}')`;

/**
 * Food, with Dining out (and Coffee under it) and Groceries; Health with
 * only Pharmacy; and Rent. Two transactions are set to Groceries, one each
 * to Coffee, Pharmacy and Rent.
 */
const CATEGORIES = `
  INSERT INTO accounts VALUES ('Checking', 'USD', 'Bank', NULL);
  INSERT INTO sources (hash, remarks) VALUES (${SOURCE_HASH_SQL}, 'statement.csv');
  INSERT INTO categories VALUES ('Food', NULL), ('Health', NULL), ('Rent', NULL),
    ('Dining out', 'Food'), ('Coffee', 'Dining out'), ('Groceries', 'Food'), ('Pharmacy', 'Health');
  ${transaction(1, "Corner Market", "Groceries")};
  ${transaction(2, "Fresh Fields", "Groceries")};
  ${transaction(3, "Café Lumen", "Coffee")};
  ${transaction(4, "City Pharmacy", "Pharmacy")};
  ${transaction(5, "Landlord", "Rent")}`;

/** The tree, top to bottom, two spaces in for each level: "  Dining out". */
const OUTLINE = [
  "Food",
  "  Dining out",
  "    Coffee",
  "  Groceries",
  "Health",
  "  Pharmacy",
  "Rent",
];

beforeEach(async () => {
  vi.mocked(downloadDatabase).mockReset();
  vi.mocked(downloadDatabasePart).mockReset();
  vi.mocked(replaceDatabase).mockReset();
  vi.mocked(replaceDatabase).mockResolvedValue(UPLOADED);
  vi.mocked(appendDatabasePart).mockReset();
  vi.mocked(appendDatabasePart).mockResolvedValue(UPLOADED);
  await page.viewport(1280, 800);
});

const settings = () => page.getByRole("dialog", { name: "Settings" });
const nameField = (name: string) =>
  settings().getByRole("textbox", { name: `Name of ${name}`, exact: true });
const handle = (name: string) =>
  settings().getByRole("button", { name: `Move ${name}`, exact: true });
/** A category's row: what's dropped on it goes under it. */
const rowOf = (name: string) => nameField(name).element().closest("li")!;
const topLevel = () => settings().getByText("Top level", { exact: true });
/** What a move from the keyboard says it's doing. */
const moving = () => settings().getByText(/^Moving /);

/** The tree as shown (see OUTLINE). */
const outline = () =>
  [...settings().element().querySelectorAll<HTMLElement>("li[data-drop-on]")].map((row) => {
    // Set in 0.5rem, and 2rem more for each level.
    const depth = (parseFloat(row.style.paddingLeft) - 0.5) / 2;
    return `${"  ".repeat(depth)}${row.getAttribute("data-drop-on")}`;
  });

/** The categories as saved, each with its parent: "Coffee < Dining out". */
async function saved() {
  const rows = await querySaved("SELECT name, parent FROM categories ORDER BY name");
  return rows.map(({ name, parent }) => `${String(name)} < ${String(parent)}`);
}

/** Waits for the latest view transition (the avatar's menu opening or closing) to end. */
async function transitionEnds(startViewTransition: ReturnType<typeof vi.spyOn>) {
  await (startViewTransition.mock.results.at(-1)!.value as ViewTransition).finished;
}

/**
 * Logged in on the transactions page, with CATEGORIES, and the settings
 * opened from the avatar's menu, on the categories. The page takes no
 * clicks while the menu grows or shrinks.
 */
async function opened() {
  await loggedIn(await storedDatabase(CATEGORIES));
  const app = await renderApp("/transactions");
  await openSettings();
  await expect.poll(outline).toEqual(OUTLINE);
  return app;
}

/** Opens the settings from the avatar's menu. */
async function openSettings() {
  const startViewTransition = vi.spyOn(document, "startViewTransition");
  await userEvent.click(page.getByRole("button", { name: "Logged in as alice" }));
  await transitionEnds(startViewTransition);
  await userEvent.click(page.getByRole("button", { name: "Settings" }));
  await transitionEnds(startViewTransition);
  startViewTransition.mockRestore();
  await expect.element(settings()).toBeVisible();
}

/** Closes the settings, and saves the database: Save is under them. */
async function save() {
  await userEvent.click(settings().getByRole("button", { name: "Close settings" }));
  await userEvent.click(page.getByRole("button", { name: "Save" }));
}

/** Drags `from`'s handle with the mouse to `to` (the middle of an element, or a point) and lets go there. */
async function drag(from: string, to: Element | Point) {
  const start = pointIn(handle(from).element());
  await mouse.move(start);
  await mouse.down(start);
  // Past the slop before it counts as a drag.
  await mouse.move({ x: start.x + 10, y: start.y + 10 });
  const end = to instanceof Element ? pointIn(to) : to;
  await mouse.move(end);
  await mouse.up(end);
}

/** Ctrl+Z or Ctrl+Y, outside the names' fields, which undo their own typing. */
async function travel(key: "z" | "y") {
  (document.activeElement as HTMLElement | null)?.blur();
  await userEvent.keyboard(`{Control>}${key}{/Control}`);
}

describe("the settings", () => {
  it("open from the avatar's menu on the categories, listing the sections to come", async () => {
    await opened();

    await expect.element(settings().getByRole("heading", { name: "Categories" })).toBeVisible();
    const sections = settings().getByRole("navigation", { name: "Settings" }).getByRole("button");
    expect(sections.elements().map((section) => section.textContent)).toEqual([
      "Categories",
      "CurrenciesSoon",
      "AccountsSoon",
      "SessionsSoon",
      "Time machineSoon",
    ]);
    await expect
      .element(settings().getByRole("button", { name: "Categories" }))
      .toHaveAttribute("aria-current", "page");
  });

  it("say a section is still to come", async () => {
    await opened();

    await userEvent.click(settings().getByRole("button", { name: /^Sessions/ }));

    await expect.element(settings().getByText("This is coming soon.")).toBeVisible();
  });

  it("close with their button", async () => {
    await opened();

    await userEvent.click(settings().getByRole("button", { name: "Close settings" }));

    await expect.element(settings()).not.toBeInTheDocument();
  });

  it("close with Escape", async () => {
    await opened();

    await userEvent.keyboard("{Escape}");

    await expect.element(settings()).not.toBeInTheDocument();
  });

  it("close with a press outside them, but not with a drag let go outside them", async () => {
    await opened();
    const outside = { x: 5, y: 5 };

    await drag("Rent", outside);
    await expect.element(settings()).toBeVisible();

    await mouse.move(outside);
    await mouse.down(outside);
    await mouse.up(outside);
    await expect.element(settings()).not.toBeInTheDocument();
  });

  it("on a phone, list the sections first, then show the one picked, with a way back", async () => {
    await page.viewport(375, 812);
    await loggedIn(await storedDatabase(CATEGORIES));
    await renderApp("/transactions");
    await openSettings();
    const sections = settings().getByRole("navigation", { name: "Settings" });
    // Hidden, neither has a role to be found by.
    const heading = settings().getByRole("heading", { name: "Categories" });

    await expect.element(sections).toBeVisible();
    expect(heading.query()).toBeNull();
    // Within the screen.
    expect(rect(settings()).right).toBeLessThanOrEqual(375);

    await userEvent.click(sections.getByRole("button", { name: "Categories" }));
    await expect.element(heading).toBeVisible();
    expect(sections.query()).toBeNull();

    await userEvent.click(settings().getByRole("button", { name: "Settings", exact: true }));
    await expect.element(sections).toBeVisible();
  });
});

describe("the categories", () => {
  it("show a dot in its colour for each top-level category only", async () => {
    await opened();

    const dotted = (name: string) => rowOf(name).querySelector("span.rounded-full") !== null;
    expect(OUTLINE.map((line) => line.trim()).filter(dotted)).toEqual(["Food", "Health", "Rent"]);
  });

  it("show a category's count of transactions while its row's hovered, only without subcategories", async () => {
    await opened();
    const count = (name: string) => rowOf(name).lastElementChild!;

    expect(count("Groceries").textContent).toBe("2 transactions");
    expect(count("Coffee").textContent).toBe("1 transaction");
    expect(getComputedStyle(count("Groceries")).opacity).toBe("0");
    // A parent's last is its name.
    expect(rowOf("Food").textContent).not.toMatch(/transaction/);

    await userEvent.hover(nameField("Groceries"));

    await expect.poll(() => getComputedStyle(count("Groceries")).opacity).toBe("1");
  });

  it("don't show a count for a handle pressed with the mouse", async () => {
    await opened();
    const count = rowOf("Rent").lastElementChild!;

    await userEvent.click(handle("Rent"));
    await userEvent.unhover(handle("Rent"));

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(getComputedStyle(count).opacity).toBe("0");
  });

  describe("moved", () => {
    it("by dragging a category's handle onto the one it goes under, saved with the rest", async () => {
      await opened();

      await drag("Rent", rowOf("Health"));

      await expect
        .poll(outline)
        .toEqual([
          "Food",
          "  Dining out",
          "    Coffee",
          "  Groceries",
          "Health",
          "  Pharmacy",
          "  Rent",
        ]);
      await save();
      await expect.poll(saved).toContain("Rent < Health");
    });

    it("to the top level, by dragging it onto the strip over the tree", async () => {
      await opened();

      await drag("Coffee", topLevel().element());

      // Dining out, with nothing left in it or set to it, is deleted.
      await expect
        .poll(outline)
        .toEqual(["Coffee", "Food", "  Groceries", "Health", "  Pharmacy", "Rent"]);
    });

    it("with its subcategories", async () => {
      await opened();

      await drag("Dining out", rowOf("Rent"));

      await expect
        .poll(outline)
        .toEqual([
          "Food",
          "  Groceries",
          "Health",
          "  Pharmacy",
          "Rent",
          "  Dining out",
          "    Coffee",
        ]);
    });

    it("not inside its own subcategory", async () => {
      await opened();

      await drag("Food", rowOf("Coffee"));

      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(outline()).toEqual(OUTLINE);
    });

    it("from the keyboard: picked up, aimed with the arrows, and put down", async () => {
      await opened();
      handle("Rent").element().focus();

      await userEvent.keyboard("{Enter}");
      // Food, Dining out, Coffee, Groceries, Health: the top level's no place
      // for one already there.
      await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
      await expect
        .poll(() => moving().element().textContent)
        .toMatch(/^Moving Rent under Health\./);
      await userEvent.keyboard("{Enter}");

      await expect.poll(outline).toContain("  Rent");
      expect(outline().indexOf("  Rent")).toBe(outline().indexOf("  Pharmacy") + 1);
    });

    it("from the keyboard, cancelled with Escape, the settings staying open", async () => {
      await opened();
      handle("Rent").element().focus();

      await userEvent.keyboard("{Enter}{ArrowDown}{Escape}");

      await expect.element(moving()).not.toBeInTheDocument();
      await expect.element(settings()).toBeVisible();
      expect(outline()).toEqual(OUTLINE);
    });

    it.runIf(canTouch)("by touch", async () => {
      await opened();
      const start = pointIn(handle("Rent").element());

      await touch.start(start);
      await touch.move({ x: start.x + 10, y: start.y + 10 });
      await touch.move(pointIn(rowOf("Health")));
      await touch.move(pointIn(rowOf("Health")));
      await touch.end();

      await expect.poll(outline).toContain("  Rent");
      await expect.element(settings()).toBeVisible();
    });

    it("deleting a parent left with nothing using it, which an undo brings back", async () => {
      await opened();

      await drag("Pharmacy", topLevel().element());

      await expect
        .poll(outline)
        .toEqual(["Food", "  Dining out", "    Coffee", "  Groceries", "Pharmacy", "Rent"]);
      // Without a word.
      expect(page.getByRole("alert").query()).toBeNull();

      await travel("z");
      await expect.poll(outline).toEqual(OUTLINE);
    });

    it("undone and redone with Ctrl+Z and Ctrl+Y", async () => {
      await opened();
      await drag("Rent", rowOf("Health"));
      await expect.poll(outline).toContain("  Rent");

      await travel("z");
      await expect.poll(outline).toEqual(OUTLINE);

      await travel("y");
      await expect.poll(outline).toContain("  Rent");
    });
  });

  describe("renamed", () => {
    it("where they are, keeping focus where the new name sorts, saved with the rest", async () => {
      await opened();

      await userEvent.fill(nameField("Rent"), "Apartment");
      await userEvent.keyboard("{Enter}");

      await expect
        .poll(outline)
        .toEqual([
          "Apartment",
          "Food",
          "  Dining out",
          "    Coffee",
          "  Groceries",
          "Health",
          "  Pharmacy",
        ]);
      await expect.element(nameField("Apartment")).toHaveFocus();
      await save();
      await expect.poll(saved).toContain("Apartment < null");
      expect(
        await querySaved("SELECT category FROM transactions WHERE counterparty = 'Landlord'"),
      ).toEqual([{ category: "Apartment" }]);
    });

    it("when the name's left", async () => {
      await opened();

      await userEvent.fill(nameField("Coffee"), "Espresso");
      await userEvent.click(settings().getByRole("heading", { name: "Categories" }));

      await expect.poll(outline).toContain("    Espresso");
    });

    it("not to another category's name, in whatever case, saying so", async () => {
      await opened();

      await userEvent.fill(nameField("Rent"), "food");
      await userEvent.keyboard("{Enter}");

      await expect
        .element(settings().getByRole("alert"))
        .toHaveTextContent("“Food” already exists");
      await expect.element(nameField("Rent")).toHaveAttribute("aria-invalid", "true");
      expect(outline()).toEqual(OUTLINE);
    });

    it("not when Escape puts the name back, the settings staying open", async () => {
      await opened();

      await userEvent.fill(nameField("Rent"), "Apartment");
      await userEvent.keyboard("{Escape}");

      await expect.element(nameField("Rent")).toHaveValue("Rent");
      await expect.element(settings()).toBeVisible();
    });

    it("in the transactions, which a filter keeps hidden", async () => {
      await loggedIn(await storedDatabase(CATEGORIES));
      await renderApp("/transactions");
      // The overview, hidden, lists them too.
      const landlord = () => page.getByText("Landlord").shown();
      await expect.element(landlord()).toBeVisible();
      await userEvent.click(page.getByRole("button", { name: /^Category/ }));
      await userEvent.click(page.getByRole("checkbox", { name: "Rent" }));
      await userEvent.keyboard("{Escape}");
      await expect.element(landlord()).not.toBeInTheDocument();
      await openSettings();

      await userEvent.fill(nameField("Rent"), "Apartment");
      await userEvent.keyboard("{Enter}");
      await expect.element(nameField("Apartment")).toBeVisible();
      await userEvent.click(settings().getByRole("button", { name: "Close settings" }));

      // Still hidden, under its new name.
      await expect.element(page.getByText("Corner Market").shown()).toBeVisible();
      expect(landlord().query()).toBeNull();
      await userEvent.click(page.getByRole("button", { name: /^Category/ }));
      await expect.element(page.getByRole("checkbox", { name: "Apartment" })).not.toBeChecked();
    });
  });
});
