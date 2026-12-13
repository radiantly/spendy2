import { describe, expect, it } from "vitest";
import { cellsOf, splitPrefix, tabSeparated } from "./clipboard.ts";

describe("tabSeparated", () => {
  it("puts a row to a line, its cells apart by tabs", () => {
    expect(
      tabSeparated([
        ["a", "b"],
        ["c", ""],
      ]),
    ).toBe("a\tb\nc\t");
  });

  it("quotes a cell with a tab, a line break or a quote, doubling its quotes", () => {
    expect(tabSeparated([["a\tb", "two\nlines", 'say "hi"', "plain"]])).toBe(
      '"a\tb"\t"two\nlines"\t"say ""hi"""\tplain',
    );
    expect(tabSeparated([["carriage\rreturn"]])).toBe('"carriage\rreturn"');
  });

  it("is nothing for no cells", () => {
    expect(tabSeparated([])).toBe("");
  });
});

describe("cellsOf", () => {
  it("reads a row to a line, its cells apart by tabs", () => {
    expect(cellsOf("a\tb\nc\t")).toEqual([
      ["a", "b"],
      ["c", ""],
    ]);
  });

  it("reads one cell, and nothing as one empty cell", () => {
    expect(cellsOf("Corner Market")).toEqual([["Corner Market"]]);
    expect(cellsOf("")).toEqual([[""]]);
  });

  it("ends the last row at a line break ending the text, as Excel copies", () => {
    expect(cellsOf("a\tb\r\nc\td\r\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(cellsOf("a\n")).toEqual([["a"]]);
  });

  it("keeps an empty line in the middle as a row of one empty cell", () => {
    expect(cellsOf("a\n\nb")).toEqual([["a"], [""], ["b"]]);
  });

  it("reads quoted cells, with tabs, line breaks and doubled quotes in them", () => {
    expect(cellsOf('"a\tb"\t"two\nlines"\t"say ""hi"""\tplain')).toEqual([
      ["a\tb", "two\nlines", 'say "hi"', "plain"],
    ]);
  });

  it("reads back what tabSeparated writes", () => {
    const cells = [
      ["2026-10-10", 'quote "x"', ""],
      ["line\r\nbreak", "tab\there", "USD 1,234.50"],
    ];

    expect(cellsOf(tabSeparated(cells))).toEqual(cells);
  });

  it("takes quotes inside a cell as they are", () => {
    expect(cellsOf('say "hi"\tb')).toEqual([['say "hi"', "b"]]);
  });

  it("takes a quote that's never closed as the start of the rest", () => {
    expect(cellsOf('"open\tb')).toEqual([["open\tb"]]);
  });

  it("keeps rows of different lengths as they are", () => {
    expect(cellsOf("a\tb\tc\nd")).toEqual([["a", "b", "c"], ["d"]]);
  });
});

describe("splitPrefix", () => {
  it("splits the letters before the text off it", () => {
    expect(splitPrefix("USD 1,234.50")).toEqual({ prefix: "USD", text: "1,234.50" });
    expect(splitPrefix("eur+10")).toEqual({ prefix: "eur", text: "+10" });
    expect(splitPrefix("  JPY   500 ")).toEqual({ prefix: "JPY", text: "500 " });
  });

  it("has no prefix without letters first", () => {
    expect(splitPrefix("1,234.50")).toEqual({ text: "1,234.50" });
    expect(splitPrefix("+10 USD")).toEqual({ text: "+10 USD" });
  });

  it("is a prefix alone, with no text", () => {
    expect(splitPrefix("USD")).toEqual({ prefix: "USD", text: "" });
  });
});
