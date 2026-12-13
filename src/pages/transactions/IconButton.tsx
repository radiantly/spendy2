import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
// The find widget's own, as people know them from code editors.
import { VscCaseSensitive, VscRegex } from "react-icons/vsc";
import type { SearchQuery } from "./search.ts";
import { TOOLTIP_FADE, type useTooltips } from "./tooltips.ts";

export type Tooltips = ReturnType<typeof useTooltips>;

/**
 * A button that's just an icon, named by its tooltip (see `useTooltips`).
 * Pressing it keeps focus where it was, so the grid's selection and keys
 * carry on. `action` is what pressing it does; while it's null, the button
 * is disabled, but keeps its tooltip, and focus. With `pressed`, it's a
 * toggle, tinted while on. A `small` one fits inside a field: it shows as
 * a small rounded square, rather than a circle, but can be pressed across
 * the field's height, and a pixel either side.
 *
 * The tooltip is a popover, above the button: in the top layer, so nothing
 * it's in (a menu that scrolls, say) cuts it off or scrolls to it. It's
 * shown again each time it opens, so it's over anything shown since.
 */
function IconButton({
  label,
  action,
  pressed,
  small = false,
  tooltips,
  children,
}: {
  label: string;
  action?: (() => void) | null;
  pressed?: boolean;
  small?: boolean;
  tooltips: Tooltips;
  children: ReactNode;
}) {
  const tooltipId = useId();
  const { shown } = tooltips;
  const open = shown?.id === tooltipId;
  // It fades in and out, but not when one takes another's place.
  const fades = open ? !shown.swapped : shown === null;
  const disabled = action === null;
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const anchorName = `--tooltip-${tooltipId.replace(/[^\w-]/g, "")}`;
  useLayoutEffect(() => {
    const tooltip = tooltipRef.current!;
    if (open) {
      // To the top of the top layer.
      tooltip.hidePopover();
      tooltip.showPopover();
    } else if (!fades) tooltip.hidePopover();
    // Fading, it hides once it has faded (see onTransitionEnd).
  }, [open, fades]);
  // On the field's background, hovering lightens it instead.
  const hover = small
    ? "group-hover:bg-surface group-hover:text-ink"
    : "group-hover:bg-field group-hover:text-ink";
  return (
    <span>
      {/* Where it can be pressed; what shows of it is inside. */}
      <button
        type="button"
        aria-labelledby={tooltipId}
        aria-disabled={disabled || undefined}
        aria-pressed={pressed}
        onClick={action ?? undefined}
        onMouseDown={(event) => event.preventDefault()}
        // Not for touch, where there's no hovering.
        onPointerEnter={(event) => event.pointerType === "mouse" && tooltips.hover(tooltipId)}
        onPointerLeave={tooltips.hide}
        onFocus={(event) =>
          event.currentTarget.matches(":focus-visible") && tooltips.showNow(tooltipId)
        }
        onBlur={tooltips.hide}
        style={{ anchorName }}
        className={`group grid cursor-default place-items-center outline-none ${small ? "h-9 w-5.5" : "size-9"} ${
          disabled ? "opacity-60" : ""
        }`}
      >
        <span
          className={`grid place-items-center group-focus-visible:outline-2 group-focus-visible:-outline-offset-2 group-focus-visible:outline-focus ${
            small ? "size-5 rounded-sm text-base" : "size-9 rounded-full text-xl"
          } ${pressed ? "bg-focus/40 text-ink" : "text-ink-muted"} ${
            disabled || pressed ? "" : hover
          }`}
        >
          {children}
        </span>
      </button>
      <span
        ref={tooltipRef}
        id={tooltipId}
        role="tooltip"
        popover="manual"
        onTransitionEnd={(event) => {
          if (!open && event.propertyName === "opacity") event.currentTarget.hidePopover();
        }}
        // Over the browser's popover defaults: centred above the button, or
        // under it where there's no room above.
        style={{
          positionAnchor: anchorName,
          positionArea: "block-start",
          positionTryFallbacks: "flip-block",
        }}
        className={`pointer-events-none m-0 my-2 rounded-md border-0 bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-canvas [inset:auto] ${
          open ? "opacity-100" : "invisible opacity-0"
        } ${fades ? `${TOOLTIP_FADE} starting:opacity-0` : ""}`}
      >
        {label}
      </span>
    </span>
  );
}

/**
 * The toggles at the end of a field searching for `query`'s text: matching
 * case, then searching by a regular expression. Each shows 2px from the
 * other, and from the field's end, and can be pressed a pixel further either
 * side (see IconButton).
 */
export function SearchToggles({
  query,
  change,
  tooltips,
}: {
  query: SearchQuery;
  change: (query: SearchQuery) => void;
  tooltips: Tooltips;
}) {
  return (
    <span className="mr-px flex">
      <IconButton
        label="Match case"
        action={() => change({ ...query, matchCase: !query.matchCase })}
        pressed={query.matchCase}
        small
        tooltips={tooltips}
      >
        <VscCaseSensitive />
      </IconButton>
      <IconButton
        label="Use regular expression"
        action={() => change({ ...query, regex: !query.regex })}
        pressed={query.regex}
        small
        tooltips={tooltips}
      >
        <VscRegex />
      </IconButton>
    </span>
  );
}

export default IconButton;
