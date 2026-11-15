/**
 * The settings' queries for the categories: reading them with how many
 * transactions each has, and moving or renaming one.
 */

/** A category, with its parent and how many transactions are set to it. */
export type CategoryCount = {
  name: string;
  /** As the categories table spells it. */
  parent: string | null;
  /** Set to it, not to its subcategories. Duplicates count. */
  count: number;
};

/**
 * Every category, with its parent and count of transactions, as the
 * categories table spells both, alphabetical, ignoring case (the names are
 * `COLLATE NOCASE`). Read the result as `CategoryCount`s.
 */
export const LIST_CATEGORY_COUNTS = `
  SELECT
    category.name,
    parent.name AS parent,
    (SELECT count(*) FROM transactions WHERE transactions.category = category.name) AS count
  FROM categories AS category LEFT JOIN categories AS parent ON parent.name = category.parent
  ORDER BY category.name
`;

/**
 * Renames a category. The schema renames it where it's used too: in its
 * transactions, and as its subcategories' parent. Bind `[to, from]`.
 */
export const RENAME_CATEGORY = `UPDATE categories SET name = ? WHERE name = ?`;

/**
 * Puts a category under another, or at the top level (a null parent). The
 * schema refuses one put inside its own subcategory, and deletes a parent it
 * leaves with nothing using it. Bind `[parent, name]`.
 */
export const MOVE_CATEGORY = `UPDATE categories SET parent = ? WHERE name = ?`;
