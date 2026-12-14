/**
 * Reading numbers written in a locale. Intl formats numbers but can't read
 * them back, so what it writes is found out from it (`formatToParts`) and
 * undone: the locale's digits, separators and signs become the plain ones
 * of a numeric literal, `1.234.567,50` in de-DE becoming `1234567.50`.
 */

/** How a locale writes numbers: the characters to turn into plain ones. */
type NumberSymbols = {
  /** What a group separator is typed as: removed. */
  group: RegExp;
  /** The decimal separator: becomes `.`. */
  decimal: string;
  /** Each of the locale's digits that isn't a plain one, as the plain one. */
  digits: ReadonlyMap<string, string>;
  /** The locale's minus, where it isn't `-` (like U+2212): becomes `-`. */
  minus: string;
  /** The locale's plus: becomes `+`. */
  plus: string;
};

/**
 * Characters written with numbers only to keep them left to right in
 * right-to-left text (as ar-EG and fa-IR write them), removed. Not
 * locale-specific: copied from one locale's text, they can be in any.
 */
const DIRECTION_MARKS = /[\u061C\u200E\u200F]/gu;

/** Separators that look alike, so whichever was typed counts: spaces of any width, apostrophes. */
const SPACES = /\s/u;
const APOSTROPHES = /['’]/u;

/** Each locale's symbols (see `symbolsOf`), by locale ("" for the reader's). */
const symbolsByLocale = new Map<string, NumberSymbols>();

/** How `locale` (the reader's when undefined) writes numbers. */
function symbolsOf(locale: string | undefined): NumberSymbols {
  const key = locale ?? "";
  let symbols = symbolsByLocale.get(key);
  if (symbols !== undefined) return symbols;

  // Large enough that every locale groups it, even those that leave four
  // digits ungrouped (es-ES writes 1234).
  const parts = new Intl.NumberFormat(locale, { signDisplay: "always" }).formatToParts(-1234567.5);
  const part = (type: Intl.NumberFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  const group = part("group") ?? ",";
  const written = new Intl.NumberFormat(locale, { useGrouping: false }).format(1234567890);
  const plus =
    new Intl.NumberFormat(locale, { signDisplay: "always" })
      .formatToParts(1)
      .find((p) => p.type === "plusSign")?.value ?? "+";

  symbols = {
    group: SPACES.test(group)
      ? /\s/gu
      : APOSTROPHES.test(group)
        ? /['’]/gu
        : new RegExp(RegExp.escape(group), "gu"),
    decimal: part("decimal") ?? ".",
    // 1234567890 written in the locale: its digit for each plain one.
    digits: new Map(
      [...written]
        .map((digit, index): [string, string] => [digit, "1234567890"[index]!])
        .filter(([digit, plain]) => digit !== plain),
    ),
    minus: part("minusSign") ?? "-",
    plus,
  };
  symbolsByLocale.set(key, symbols);
  return symbols;
}

/**
 * `text`, a number written in `locale` (the reader's when undefined), with
 * the plain characters of a numeric literal in place of the locale's own:
 * its digits as 0–9, its decimal separator as `.`, its signs as `+` and `-`,
 * and its group separators gone. Plain digits and signs are read too, as
 * they're what a keyboard types. A separator is read as the locale has it:
 * in de-DE, `1.234` is a thousand and more, as the locale writes it.
 * Nothing else is checked: what's left may not be a number.
 */
export function plainNumber(text: string, locale: string | undefined) {
  const { group, decimal, digits, minus, plus } = symbolsOf(locale);
  let plain = text.replace(DIRECTION_MARKS, "").replace(group, "");
  if (digits.size > 0) plain = [...plain].map((char) => digits.get(char) ?? char).join("");
  // After the groups are gone, so a decimal separator that's `.` in another
  // locale isn't taken for one.
  return plain.replaceAll(decimal, ".").replaceAll(minus, "-").replaceAll(plus, "+");
}

/**
 * A regular expression's source for one of `locale`'s group separators,
 * as it's written or typed (see `plainNumber`): `,` in en-US, `\.` in
 * de-DE, any space in fr-FR.
 */
export function groupSource(locale: string | undefined) {
  return symbolsOf(locale).group.source;
}

/** `locale`'s decimal separator (the reader's when undefined): `.` in en-US, `,` in de-DE. */
export function decimalSeparator(locale: string | undefined) {
  return symbolsOf(locale).decimal;
}
