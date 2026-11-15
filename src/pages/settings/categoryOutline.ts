/**
 * The categories as the settings list them, a tree listed top to bottom,
 * and what can be done to them there.
 */

import { sameNocase } from "../../db/nocase.ts";
import type { CategoryCount } from "../../db/queries/categories.ts";

/** A category as a row of the tree. */
export type OutlineRow = {
  category: CategoryCount;
  /** How many categories it's under: 0 at the top level. */
  depth: number;
  /** The name of the top-level category it's in: its own, for one. */
  top: string;
  /** Whether it has no subcategories. */
  leaf: boolean;
};

const byName = new Intl.Collator(undefined, { sensitivity: "base" });

/**
 * `categories` as rows, each followed by its subcategories, by name at each
 * level. A category whose parent isn't listed is at the top.
 */
export function categoryOutline(categories: readonly CategoryCount[]): OutlineRow[] {
  const names = new Set(categories.map(({ name }) => name));
  const under = Map.groupBy(categories, ({ parent }) =>
    parent !== null && names.has(parent) ? parent : null,
  );
  const rows: OutlineRow[] = [];
  const add = (parent: string | null, depth: number, top: string | null) => {
    const children = (under.get(parent) ?? []).toSorted((a, b) => byName.compare(a.name, b.name));
    for (const category of children) {
      const topName = top ?? category.name;
      rows.push({ category, depth, top: topName, leaf: !under.has(category.name) });
      add(category.name, depth + 1, topName);
    }
  };
  add(null, 0, null);
  return rows;
}

/** The names of every category under `name`: its subcategories, and theirs. */
function descendantsOf(categories: readonly CategoryCount[], name: string): Set<string> {
  const found = new Set<string>();
  const add = (parent: string) => {
    for (const category of categories)
      if (category.parent === parent && !found.has(category.name)) {
        found.add(category.name);
        add(category.name);
      }
  };
  add(name);
  return found;
}

/**
 * Whether moving `name` under `parent`, or to the top level (null), would
 * change anything, and can be done: it isn't there already, and `parent`
 * isn't it, nor inside it.
 */
export function canMove(
  categories: readonly CategoryCount[],
  name: string,
  parent: string | null,
): boolean {
  const category = categories.find((each) => each.name === name);
  if (category === undefined || category.parent === parent) return false;
  if (parent === null) return true;
  return parent !== name && !descendantsOf(categories, name).has(parent);
}

/**
 * Why `from` can't be renamed `to`, trimmed, or null if it can: a category
 * needs a name, and no two can have the same one, in whatever case (as the
 * schema compares them). Its own name in another case is fine.
 */
export function renameProblem(
  categories: readonly CategoryCount[],
  from: string,
  to: string,
): string | null {
  const name = to.trim();
  if (name === "") return "A category needs a name";
  const clash = categories.find(
    (category) => category.name !== from && sameNocase(category.name, name),
  );
  return clash ? `“${clash.name}” already exists` : null;
}
