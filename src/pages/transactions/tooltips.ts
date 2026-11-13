/*
 * How the page's tooltips, and the labels that come and go as they do, show
 * and hide: the action bar's tooltips (see ActionBar) and the total under
 * the selected amounts (see TransactionsTable).
 */
import { useEffect, useRef, useState } from "react";

/** How long before one shows: the pointer resting on its button, say (ms). */
const TOOLTIP_DELAY = 500;
/** How soon after a tooltip hides the next shows without the wait (ms). */
const TOOLTIP_SKIP_DELAY = 300;
/** Fades one in and out, between `opacity-100` and `invisible opacity-0`. */
export const TOOLTIP_FADE = "transition-[opacity,visibility] duration-150";

/**
 * Which of a set of tooltips shows, each known by an id: one at a time,
 * after a moment (the pointer resting on its button, say), or at once (on
 * keyboard focus). Once one has shown, moving straight on to another shows
 * that one at once, as tooltips do, until none has been wanted for a
 * moment: the same one again too. `swapped` is set for one shown straight
 * on like that, which takes its place at once rather than fading in.
 */
export function useTooltips() {
  const [shown, setShown] = useState<{ id: string; swapped: boolean } | null>(null);
  const timerRef = useRef(0);
  // Whether a tooltip has just shown, so the next one needn't wait.
  const warmRef = useRef(false);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  function showNow(id: string) {
    clearTimeout(timerRef.current);
    setShown({ id, swapped: warmRef.current });
    warmRef.current = true;
  }

  return {
    shown,
    showNow,
    hover(id: string) {
      clearTimeout(timerRef.current);
      if (warmRef.current) showNow(id);
      else timerRef.current = window.setTimeout(() => showNow(id), TOOLTIP_DELAY);
    },
    hide() {
      clearTimeout(timerRef.current);
      setShown(null);
      timerRef.current = window.setTimeout(() => {
        warmRef.current = false;
      }, TOOLTIP_SKIP_DELAY);
    },
  };
}
