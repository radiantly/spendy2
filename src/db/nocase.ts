/**
 * Names as SQLite's NOCASE collation compares them, as the categories' and
 * accounts' are: only A-Z fold, so "épicerie" and "Épicerie" differ.
 */

/** `name` as NOCASE compares it. */
export const nocase = (name: string) => name.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());

/** Whether NOCASE takes `a` and `b` for the same name. */
export const sameNocase = (a: string, b: string) => nocase(a) === nocase(b);
