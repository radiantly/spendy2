import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { conversionNote } from "./conversionNoteText.ts";

/**
 * Fades a tooltip in and out, between `opacity-100` and `invisible opacity-0`,
 * as the action bar's do (see the transactions' `TOOLTIP_FADE`).
 */
const FADE = "transition-[opacity,visibility] duration-150";

/**
 * An asterisk after an amount that isn't only what's stored (see
 * `conversionNote`), which says so when it's hovered, focused or pressed:
 * pressing is how a touch screen asks. Nothing when there's nothing to say.
 *
 * What it says is in the top layer, by the asterisk: it can't make the page
 * wider than the window, and it goes to whichever side of the asterisk it
 * fits on.
 */
function ConversionNote({ estimated, skipped }: { estimated: number; skipped: number }) {
  const id = useId();
  // The asterisk the note's placed by: one per amount.
  const anchor = `--conversion-note-${id.replace(/\W/g, "")}`;
  // Pressing keeps it open until it's pressed again, or loses focus.
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const note = conversionNote(estimated, skipped);
  if (note === null) return null;
  const open = pinned || hovered || focused;

  return (
    <span className="inline-block align-top text-[0.5em] leading-none">
      <button
        type="button"
        aria-label="About this amount"
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setPinned(!pinned)}
        // Not for touch, where there's no hovering.
        onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={(event) => setFocused(event.currentTarget.matches(":focus-visible"))}
        onBlur={() => {
          setFocused(false);
          setPinned(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          setPinned(false);
          setFocused(false);
        }}
        className="relative cursor-help rounded-sm px-[0.08em] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        *
        {/* Where the asterisk's drawn, for the note to be placed by: the
          glyph only fills the top of its line, ending 53% of the way down it
          (at any size, as the line's one em). */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[53%]"
          style={{ anchorName: anchor }}
        />
      </button>
      <Note id={id} anchor={anchor} open={open}>
        {note}
      </Note>
    </span>
  );
}

/**
 * What the asterisk says, in the top layer from the start, faded in while
 * `open`. A popover only fades out in every browser this way: hiding one
 * takes it out of the top layer at once, but in Chromium.
 *
 * The popover only places it, and never changes: what's drawn, and fades,
 * is inside it. Firefox doesn't restyle a popover that's been moved to one
 * of its fallback places (as on a phone), so one that faded itself would
 * stay hidden there.
 */
function Note({
  id,
  anchor,
  open,
  children,
}: {
  id: string;
  anchor: string;
  open: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  // Before it's painted. Unmounting it hides it.
  useLayoutEffect(() => ref.current!.showPopover(), []);

  return (
    <span
      ref={ref}
      popover="manual"
      // Over the browser's popover defaults: in the middle of the window,
      // bordered and padded. Down and to the right of the asterisk, or up and
      // to the right where there's no room under it. Where there's no room
      // to its right, as on a phone, across from it (see index.css).
      className="pointer-events-none m-0 mt-0.5 w-max max-w-64 overflow-visible border-0 bg-transparent p-0 [inset:auto]"
      style={{
        positionAnchor: anchor,
        positionArea: "bottom right",
        justifySelf: "start",
        positionTryFallbacks:
          "flip-block, --conversion-note-across, --conversion-note-across-above",
      }}
    >
      {/* The tooltip itself, which hides: the asterisk's described by it
        hidden too, but not by what's hidden inside something shown. */}
      <span
        id={id}
        role="tooltip"
        // On the lime card in either theme, it's drawn as the card's
        // comparison to the last period is: dark, the same in both.
        className={`block rounded-md bg-ink-on-lime px-2.5 py-1.5 font-sans text-xs leading-snug font-medium tracking-normal text-paper ${FADE} ${
          open ? "opacity-100" : "invisible opacity-0"
        }`}
      >
        {children}
      </span>
    </span>
  );
}

export default ConversionNote;
