import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { LuGripVertical } from "react-icons/lu";
import type { CategoryChange } from "../../db/categories.ts";
import type { CategoryCount } from "../../db/queries/categories.ts";
import { CATEGORY_COLORS } from "../overview/palette.ts";
import { canMove, categoryOutline, renameProblem } from "./categoryOutline.ts";
import DragGhost from "./DragGhost.tsx";
import NameInput from "./NameInput.tsx";
import { DROP_ON, DROP_TOP, useCategoryDrag } from "./useCategoryDrag.ts";

/** How far in each level of subcategories is set, past the one it's under. */
const INDENT_REM = 2;

/** A drop target that what's dragged is over: as rows and the top level both show it. */
const TARGETED = "bg-lime/40 outline-2 -outline-offset-2 outline-solid outline-lime";

type CategoryTreeProps = {
  categories: readonly CategoryCount[];
  /** Asked for a category to be moved or renamed, which it can be. */
  onChange: (change: CategoryChange) => void;
};

/**
 * The categories as a tree, rearranged by hand: a category's handle drags
 * it onto the one it goes under, or onto the strip over the tree, to the
 * top level. From the keyboard, Enter on the handle picks it up, the arrows
 * aim it, and Enter puts it down. Names are edited where they are.
 *
 * Top-level categories have a dot in their colour, as the overview's do. A
 * category without subcategories shows its count of transactions while its
 * row's hovered.
 */
function CategoryTree({ categories, onChange }: CategoryTreeProps) {
  const rows = categoryOutline(categories);
  const colors = new Map(
    rows
      .filter(({ depth }) => depth === 0)
      .map(({ category }, index) => [
        category.name,
        CATEGORY_COLORS[index % CATEGORY_COLORS.length]!,
      ]),
  );
  const { drag, handleProps, pickUp, aim, drop, cancel } = useCategoryDrag({
    canDrop: (name, target) => canMove(categories, name, target),
    onDrop: (name, parent) => onChange({ kind: "move", name, parent }),
  });
  // Where the arrows aim what's picked up, in the order shown.
  const targets = drag
    ? [null, ...rows.map(({ category }) => category.name)].filter((target) =>
        canMove(categories, drag.name, target),
      )
    : [];

  // A row is known by its category's name, so one renamed is another row,
  // where its new name sorts: its name keeps focus there, if Enter renamed it.
  const listRef = useRef<HTMLUListElement>(null);
  const refocusRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const name = refocusRef.current;
    if (name === null) return;
    const field = listRef.current!.querySelector<HTMLInputElement>(
      `[${DROP_ON}="${CSS.escape(name)}"] input`,
    );
    if (field === null) return;
    refocusRef.current = null;
    field.focus();
  });

  /** How a drop target shows while something's dragged: aimed at, or not a place it can go. */
  const targetClass = (target: string | null) =>
    drag?.target === target
      ? TARGETED
      : drag && (drag.name === target || !canMove(categories, drag.name, target))
        ? "opacity-40"
        : "";

  function rename(from: string, to: string, keepFocus: boolean) {
    const problem = renameProblem(categories, from, to);
    if (problem !== null) return problem;
    if (keepFocus) refocusRef.current = to;
    onChange({ kind: "rename", from, to });
    return null;
  }

  function handleKeyDown(event: KeyboardEvent, name: string) {
    const act = event.key === "Enter" || event.key === " ";
    if (drag?.name !== name) {
      if (!act) return;
      event.preventDefault();
      pickUp(name);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const at = drag.target === undefined ? -1 : targets.indexOf(drag.target);
      const next = targets[Math.min(Math.max(at + step, 0), targets.length - 1)];
      if (next !== undefined) aim(next);
    } else if (act) {
      event.preventDefault();
      drop();
    } else if (event.key === "Escape") {
      // Only the move's: the settings stay open.
      event.preventDefault();
      cancel();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Over the rows as they scroll under it, so its tint is over the page's colour. */}
      <div className="sticky top-0 z-1 bg-surface">
        <div
          {...{ [DROP_TOP]: "" }}
          className={`flex min-h-10 items-center rounded-lg px-3 text-sm outline-2 -outline-offset-2 ${
            drag?.target === null
              ? TARGETED
              : `outline-dashed ${
                  drag && canMove(categories, drag.name, null)
                    ? "text-ink outline-ink-muted"
                    : "text-ink-muted outline-line"
                }`
          }`}
        >
          Top level
        </div>
      </div>
      <ul ref={listRef}>
        {rows.map(({ category, depth, top, leaf }) => {
          const { name, count } = category;
          return (
            <Row
              key={name}
              name={name}
              depth={depth}
              color={depth === 0 ? colors.get(top) : undefined}
              count={leaf ? count : undefined}
              className={targetClass(name)}
              handle={
                <button
                  type="button"
                  aria-label={`Move ${name}`}
                  aria-pressed={drag?.name === name}
                  {...handleProps(name)}
                  onKeyDown={(event) => handleKeyDown(event, name)}
                  onBlur={() => drag?.name === name && !drag.point && cancel()}
                  className="grid size-6 shrink-0 cursor-grab place-items-center rounded-md text-sm text-ink-muted select-none hover:bg-field hover:text-ink focus-visible:outline-2 focus-visible:outline-focus active:cursor-grabbing aria-pressed:bg-lime aria-pressed:text-ink-on-lime"
                >
                  <LuGripVertical aria-hidden />
                </button>
              }
            >
              <NameInput
                name={name}
                label={`Name of ${name}`}
                onRename={(to, how) => rename(name, to, how === "enter")}
              />
            </Row>
          );
        })}
      </ul>
      <DragGhost drag={drag} />
    </div>
  );
}

type RowProps = {
  name: string;
  /** How many categories it's under: it's set in that far. */
  depth: number;
  /** For a top-level category, its colour, as a dot before its name. */
  color: string | undefined;
  /** For a category without subcategories, its count of transactions. */
  count: number | undefined;
  className: string;
  handle: ReactNode;
  /** Its name. */
  children: ReactNode;
};

/**
 * A category's row, which what's dragged can be dropped on: its handle,
 * its dot, its name, heavier at the top level, and its count.
 */
function Row({ name, depth, color, count, className, handle, children }: RowProps) {
  return (
    <li
      {...{ [DROP_ON]: name }}
      className={`group flex min-h-10 items-center gap-2 rounded-lg pr-3 ${className}`}
      style={{ paddingLeft: `${0.5 + depth * INDENT_REM}rem` }}
    >
      {handle}
      {color && (
        <span
          aria-hidden
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
      )}
      <div className={`min-w-0 flex-1 ${depth === 0 ? "font-semibold" : "text-sm"}`}>
        {children}
      </div>
      {/* Only while the row's hovered, or something in it has focus the
        browser shows, as its name does while it's renamed, or its handle
        from the keyboard: not the handle pressed with the mouse. */}
      {count !== undefined && (
        <span className="text-sm text-ink-muted opacity-0 transition-opacity group-hover:opacity-100 group-has-focus-visible:opacity-100">
          {count.toLocaleString()} {count === 1 ? "transaction" : "transactions"}
        </span>
      )}
    </li>
  );
}

export default CategoryTree;
