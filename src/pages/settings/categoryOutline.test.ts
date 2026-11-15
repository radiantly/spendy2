import { describe, expect, it } from "vitest";
import type { CategoryCount } from "../../db/queries/categories.ts";
import { canMove, categoryOutline, renameProblem } from "./categoryOutline.ts";

const category = (name: string, parent: string | null = null, count = 0): CategoryCount => ({
  name,
  parent,
  count,
});
const categories = [
  category("Coffee", "Dining out", 2),
  category("Dining out", "Food", 1),
  category("Food"),
  category("Groceries", "Food", 2),
  category("Rent"),
];

describe("categoryOutline", () => {
  it("lists the tree top to bottom, each row with its depth, its top, and whether it's a leaf", () => {
    expect(
      categoryOutline(categories).map(
        ({ category: { name }, depth, top, leaf }) =>
          `${depth} ${name} ^ ${top}${leaf ? " leaf" : ""}`,
      ),
    ).toEqual([
      "0 Food ^ Food",
      "1 Dining out ^ Food",
      "2 Coffee ^ Food leaf",
      "1 Groceries ^ Food leaf",
      "0 Rent ^ Rent leaf",
    ]);
  });

  it("lists each level by name, whatever its case", () => {
    const names = categoryOutline([category("bills"), category("Car"), category("Art")]).map(
      ({ category: { name } }) => name,
    );

    expect(names).toEqual(["Art", "bills", "Car"]);
  });

  it("puts a category whose parent isn't listed at the top", () => {
    const rows = categoryOutline([category("Coffee", "Gone")]);

    expect(rows.map(({ category: { name }, depth }) => `${depth} ${name}`)).toEqual(["0 Coffee"]);
  });
});

describe("canMove", () => {
  it("lets a category go under one that isn't under it, or to the top level", () => {
    expect(canMove(categories, "Dining out", "Rent")).toBe(true);
    expect(canMove(categories, "Dining out", "Groceries")).toBe(true);
    expect(canMove(categories, "Coffee", null)).toBe(true);
  });

  it("refuses where it already is", () => {
    expect(canMove(categories, "Coffee", "Dining out")).toBe(false);
    expect(canMove(categories, "Rent", null)).toBe(false);
  });

  it("refuses a category itself, and anything under it", () => {
    expect(canMove(categories, "Food", "Food")).toBe(false);
    expect(canMove(categories, "Food", "Dining out")).toBe(false);
    expect(canMove(categories, "Food", "Coffee")).toBe(false);
  });

  it("refuses a category that isn't listed", () => {
    expect(canMove(categories, "Gone", null)).toBe(false);
  });
});

describe("renameProblem", () => {
  it("allows a new name, and the category's own in another case", () => {
    expect(renameProblem(categories, "Rent", "Housing")).toBeNull();
    expect(renameProblem(categories, "Rent", "RENT")).toBeNull();
  });

  it("refuses an empty name", () => {
    expect(renameProblem(categories, "Rent", "  ")).toBe("A category needs a name");
  });

  it("refuses another category's name, in whatever case, trimmed", () => {
    expect(renameProblem(categories, "Rent", " food ")).toBe("“Food” already exists");
  });

  it("allows names that differ beyond A-Z's case, as the schema does", () => {
    const accented = [category("épicerie"), category("Rent")];

    expect(renameProblem(accented, "Rent", "Épicerie")).toBeNull();
  });
});
