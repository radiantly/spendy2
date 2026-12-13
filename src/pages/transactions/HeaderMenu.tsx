import {
  createContext,
  use,
  useId,
  useImperativeHandle,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import type { IconType } from "react-icons";
import { FaCaretDown, FaFilter } from "react-icons/fa6";
import { FiArrowDown, FiArrowUp } from "react-icons/fi";
import { CheckboxBox } from "../../components/Checkbox.tsx";
import type { SortDirection } from "./view.ts";

/** What the grid can do with a header's menu. */
export type HeaderMenuHandle = {
  /**
   * Opens the menu from the keyboard, focusing its current choice at once,
   * so the keys that follow are the menu's.
   */
  open: () => void;
};

/** A field in a menu to type in, as a filter by text has (see ColumnMenus' TextFilter). */
const TEXT_FIELD = "input[type=search]:enabled";

/** A menu's choices, which its keys move through: its options, its fields, then its actions. */
// Not disabled ones: they can't be focused.
const CHOICES = `input[type=radio]:enabled, input[type=checkbox]:enabled, ${TEXT_FIELD}, button:enabled`;

/** The id of the menu its items are in, for the actions to close it. */
const MenuIdContext = createContext<string | undefined>(undefined);

/** What the grid gives a header's menu. */
export type GridMenuProps = {
  menuRef?: Ref<HeaderMenuHandle>;
  /** Enter in the menu: it's closed, and the grid moves on from the header. */
  onDone?: () => void;
};

/** What the grid gives a column's header with a menu. */
export type HeaderProps = GridMenuProps & { label: ReactNode };

type MenuButtonProps = GridMenuProps & {
  /** Names the anchor the menu sits by: unique among the headers. */
  anchor: string;
  /** What the button shows, filling it. */
  face: ReactNode;
  /** The button's name, when what it shows doesn't give it one. */
  name?: string;
  children: ReactNode;
};

/**
 * A header's contents: a button that opens a menu.
 *
 * The menu is a popover in the top layer, so it's over the sticky header
 * and isn't clipped by the cell. The browser opens and closes it: pressing
 * outside it or Escape closes it, as does opening another header's, and
 * Escape puts focus back where it was. Opened from the keyboard, it focuses
 * its field to type in, or else its current choice (see `focusChoice`);
 * opened by pointer, itself, so the keyboard still works in it without a
 * focus ring on a choice the pointer didn't pick.
 *
 * The button isn't in the tab order: the grid's keyboard reaches the headers
 * (see TransactionsTable).
 */
export function MenuButton({ anchor, face, name, menuRef, onDone, children }: MenuButtonProps) {
  const buttonId = useId();
  const menuId = useId();
  const anchorName = `--header-menu-${anchor}`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuElementRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(menuRef, () => ({
    open() {
      // Pressing the button, rather than showing the menu, makes it the
      // menu's button, so pressing it again closes the menu. The menu is shown
      // by the time the press returns, so its choice can be focused straight
      // away; its toggle event, which comes later, would be after keys
      // already pressed.
      buttonRef.current!.click();
      focusChoice(menuElementRef.current!);
    },
  }));

  /**
   * Keys in the menu, as in a menu rather than a form: Up and Down (and Home
   * and End) move through every choice, across the groups, without picking
   * one; Space picks or toggles it, as the inputs do themselves; Enter is
   * done with the menu. On an action (see ActionItem), Space and Enter do it,
   * as a button's own keys. In a field to type in, Up and Down move on too,
   * but Left, Right, Home and End move the caret, and Escape closes the menu
   * at once, keeping what's typed. Other inputs (a custom range's dates) keep
   * their own keys.
   */
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const menu = event.currentTarget;
    const target = event.target as HTMLElement;
    const typing = target.matches(TEXT_FIELD);
    if (event.key === "Escape" && typing) {
      // A search field's own Escape clears it first, and closes nothing.
      event.preventDefault();
      menu.hidePopover();
      return;
    }
    if (typing && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    if (event.key === "Enter") {
      if (target instanceof HTMLButtonElement) return;
      event.preventDefault();
      menu.hidePopover();
      onDone?.();
      return;
    }
    const choices = [...menu.querySelectorAll<HTMLElement>(CHOICES)];
    // -1 for the menu itself, focused when opened by pointer.
    const at = choices.indexOf(target);
    if (at === -1 && event.target !== menu) return;
    const last = choices.length - 1;
    const to: Record<string, number> = {
      ArrowDown: Math.min(at + 1, last),
      ArrowUp: at === -1 ? last : Math.max(at - 1, 0),
      Home: 0,
      End: last,
    };
    if (Object.hasOwn(to, event.key)) {
      event.preventDefault();
      choices[to[event.key]!]?.focus();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      // A radio's own: it would pick the one beside it.
      event.preventDefault();
    }
  }

  return (
    <>
      {/* Before the button, so the button can style itself while it's open (peer-open). */}
      <div
        ref={menuElementRef}
        id={menuId}
        popover="auto"
        role="dialog"
        aria-labelledby={buttonId}
        tabIndex={-1}
        onToggle={(event) => {
          const menu = event.currentTarget;
          // Opened by pointer: `open` has already focused a choice otherwise.
          if (event.newState === "open" && !menu.contains(document.activeElement)) menu.focus();
        }}
        onKeyDown={handleKeyDown}
        // Pressing in the menu isn't pressing on the header.
        onMouseDown={(event) => event.stopPropagation()}
        // Over the browser's popover defaults: in the middle of the window,
        // padded. The header's type is inherited, so it's reset.
        className="peer m-0 mt-1 w-max max-w-96 overflow-y-auto rounded-md border border-line bg-surface p-0 py-1 text-sm font-normal whitespace-nowrap text-ink shadow-lg outline-none [inset:auto]"
        style={{
          positionAnchor: anchorName,
          // Under the header, from its start; flipped to end at its end where
          // there's no room.
          positionArea: "block-end span-inline-end",
          positionTryFallbacks: "flip-inline",
          minWidth: "anchor-size(width)",
          // The position area's, less the margin above (mt-1), so it scrolls
          // rather than leaving the window.
          maxHeight: "calc(100% - 0.25rem)",
        }}
      >
        <MenuIdContext value={menuId}>{children}</MenuIdContext>
      </div>
      <button
        ref={buttonRef}
        id={buttonId}
        type="button"
        tabIndex={-1}
        popoverTarget={menuId}
        aria-label={name}
        style={{ anchorName }}
        className="flex size-full min-w-0 cursor-default items-center outline-none hover:bg-field hover:text-ink peer-open:bg-field peer-open:text-ink"
      >
        {face}
      </button>
    </>
  );
}

type HeaderMenuProps = HeaderProps & {
  /** Names the anchor the menu sits by: unique among the headers. */
  column: string;
  /** Set when the column sorts the transactions. */
  sorted?: SortDirection;
  /** Whether the menu's filters hide any transactions. */
  filtered: boolean;
  children: ReactNode;
};

/**
 * What a column's header shows (see HeaderMenu): its label, which way the
 * column sorts, if it does, and whether it filters, with a caret for the
 * menu.
 */
export function HeaderFace({
  label,
  sorted,
  filtered,
}: {
  label: ReactNode;
  sorted?: SortDirection;
  filtered: boolean;
}) {
  return (
    // The label's colour stays the same whatever the column does: the
    // arrow and the badge say it sorts or filters.
    <span className="flex min-w-0 grow items-center gap-1.5 px-2">
      <span className="truncate">{label}</span>
      {sorted === "ascending" && <FiArrowUp aria-hidden className="shrink-0 stroke-3 text-ink" />}
      {sorted === "descending" && (
        <FiArrowDown aria-hidden className="shrink-0 stroke-3 text-ink" />
      )}
      {filtered && (
        <span className="grid size-4 shrink-0 place-items-center rounded-full bg-lime text-ink-on-lime">
          <FaFilter aria-hidden className="text-[8px]" />
          <span className="sr-only">(filtered)</span>
        </span>
      )}
      <FaCaretDown aria-hidden className="ml-auto shrink-0 text-[10px] text-ink-muted" />
    </span>
  );
}

/**
 * A column header's contents that open a menu of ways to sort and filter by
 * the column (see MenuButton). The header shows which way the column sorts,
 * if it does, and whether it filters.
 */
function HeaderMenu({ column, label, sorted, filtered, children, ...menu }: HeaderMenuProps) {
  return (
    <MenuButton
      {...menu}
      anchor={column}
      face={<HeaderFace label={label} sorted={sorted} filtered={filtered} />}
    >
      {children}
    </MenuButton>
  );
}

/**
 * Focuses the menu's field to type in, ready for it, or else its current
 * choice, as a select would, or its first.
 */
function focusChoice(menu: HTMLElement) {
  (
    menu.querySelector<HTMLInputElement>(TEXT_FIELD) ??
    menu.querySelector<HTMLInputElement>("input:checked") ??
    menu.querySelector<HTMLElement>(CHOICES)
  )?.focus();
}

/** A titled group of a header menu's options. */
export function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    // min-w-0: fieldsets are otherwise as wide as their widest label, so long ones wouldn't be cut short.
    <fieldset className="min-w-0 border-b border-line pb-1 last:border-b-0">
      <legend className="px-3 pt-1.5 pb-1 text-xs font-medium text-ink-muted">{title}</legend>
      {children}
    </fieldset>
  );
}

/**
 * Where an item at `level` starts. Each level puts its box under the label
 * of the level above: past that box (1rem) and the gap after it (gap-2.5).
 */
function indent(level: number) {
  return { paddingInlineStart: `${0.75 + level * 1.625}rem` };
}

// Greyed, and not tinted on hover, while its input is disabled.
const itemClass =
  "flex items-center gap-2.5 py-1.5 pr-3 hover:bg-field has-disabled:opacity-60 has-disabled:hover:bg-transparent";

type ItemProps = {
  label: string;
  /** Shown after the label, quieter, e.g. the dates an option covers. */
  hint?: string;
  /**
   * The widest `hint` can get, for one that changes or comes and goes: its
   * room is kept, so the menu doesn't change width with it.
   */
  hintRoom?: string;
  checked: boolean;
  /** How far the item is nested under others, e.g. 1 under a "check all" item. */
  level?: number;
};

/** The label and hint, after the item's box. A long label is cut short. */
function ItemText({ label, hint, hintRoom }: Pick<ItemProps, "label" | "hint" | "hintRoom">) {
  return (
    <>
      <span className="grow truncate">{label}</span>
      {(hint !== undefined || hintRoom !== undefined) && (
        // Stacked in one cell, so it's as wide as the wider of the two.
        <span className="grid shrink-0 justify-items-end pl-4 text-xs text-ink-muted tabular-nums">
          <span className="col-start-1 row-start-1">{hint}</span>
          <span aria-hidden className="invisible col-start-1 row-start-1">
            {hintRoom}
          </span>
        </span>
      )}
    </>
  );
}

/** One of a menu group's choices, where only one can be picked. */
export function RadioItem({
  name,
  label,
  hint,
  hintRoom,
  checked,
  level = 0,
  onPick,
}: ItemProps & { name: string; onPick: () => void }) {
  return (
    <label className={itemClass} style={indent(level)}>
      {/* Drawn like CheckboxBox. */}
      <span className="relative grid size-4 shrink-0 place-items-center">
        <input
          type="radio"
          name={name}
          checked={checked}
          onChange={onPick}
          // A radio button only changes when another was checked. Picking the
          // one that is counts too: a sort picked again sorts again.
          onClick={() => {
            if (checked) onPick();
          }}
          // Space on the checked one clicks it in some browsers and does
          // nothing in others: it picks here, and is kept from them, so that
          // it picks once in each.
          onKeyDown={(event) => {
            if (checked && event.key === " ") event.preventDefault();
          }}
          onKeyUp={(event) => {
            if (!checked || event.key !== " ") return;
            event.preventDefault();
            onPick();
          }}
          className="peer size-4 cursor-pointer appearance-none rounded-full border border-line bg-field transition-[background-color,border-color,filter] checked:border-lime checked:bg-lime focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-focus enabled:hover:brightness-95"
        />
        {/* A dot over the input, as an inset shadow drawing it leaves a grainy seam in the ring. */}
        <span
          aria-hidden
          className="pointer-events-none absolute size-1.5 rounded-full bg-ink-on-lime opacity-0 transition-opacity peer-checked:opacity-100"
        />
      </span>
      <ItemText label={label} hint={hint} hintRoom={hintRoom} />
    </label>
  );
}

/**
 * One of a menu group's choices, where any can be picked. `indeterminate`
 * shows it's partly checked, for one that checks several others. A
 * `disabled` one is greyed, and the menu's keys pass it by.
 */
export function CheckboxItem({
  label,
  hint,
  hintRoom,
  checked,
  level = 0,
  indeterminate,
  disabled = false,
  onToggle,
}: ItemProps & {
  indeterminate?: boolean;
  disabled?: boolean;
  onToggle: (checked: boolean) => void;
}) {
  return (
    <label className={itemClass} style={indent(level)}>
      <CheckboxBox
        checked={checked}
        indeterminate={indeterminate}
        disabled={disabled}
        onChange={(event) => onToggle(event.target.checked)}
      />
      <ItemText label={label} hint={hint} hintRoom={hintRoom} />
    </label>
  );
}

/**
 * One of a menu's actions: picking it does it and closes the menu, putting
 * focus back where it was, as Escape does. `icon` is where the other items
 * have their box, so the labels line up.
 */
export function ActionItem({
  label,
  icon: Icon,
  onPick,
}: {
  label: string;
  icon: IconType;
  onPick: () => void;
}) {
  const menuId = use(MenuIdContext);
  return (
    <button
      type="button"
      popoverTarget={menuId}
      popoverTargetAction="hide"
      onClick={onPick}
      // Not outline-none: it would also take the style focus-visible's outline draws with.
      className={`${itemClass} w-full cursor-default text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus`}
      style={indent(0)}
    >
      <Icon aria-hidden className="size-4 shrink-0 text-ink-muted" />
      <ItemText label={label} />
    </button>
  );
}

/** Content under an item, lined up with its label like an item a level deeper. */
export function ItemDetails({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`pr-3 ${className}`} style={indent(1)}>
      {children}
    </div>
  );
}

/**
 * A filter by a list of values: an item that checks them all (or, with all
 * of them checked, unchecks them), and `children`, the values' own items,
 * under it, scrolled when there are many. `values` are those the items list,
 * and the filter keeps the ones `hidden`.
 */
export function CheckAll<T>({
  label,
  values,
  hidden,
  onHide,
  children,
}: {
  label: string;
  values: readonly T[];
  hidden: ReadonlySet<T>;
  onHide: (hidden: ReadonlySet<T>) => void;
  children: ReactNode;
}) {
  const shown = values.filter((value) => !hidden.has(value)).length;
  const all = shown === values.length;
  return (
    <>
      <CheckboxItem
        label={label}
        hint={all ? undefined : `${shown} of ${values.length}`}
        hintRoom={`${values.length} of ${values.length}`}
        checked={all}
        indeterminate={shown > 0 && !all}
        // Checking all also forgets values no longer listed.
        onToggle={(checked) => onHide(new Set(checked ? [] : values))}
      />
      {/* 7½ rows show, so a scrolled list doesn't look like it ends there. */}
      <div className="max-h-60 overflow-y-auto">{children}</div>
    </>
  );
}

export default HeaderMenu;
