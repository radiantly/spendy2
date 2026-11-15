import type { CSSProperties } from "react";
import { Toaster } from "sonner";

/**
 * Where the app's notifications show: at the top, clear of what floats at
 * the bottom of the page. sonner themes them through CSS variables, which
 * are pointed at ours.
 *
 * With an `id`, only those sent to it (`toasterId`) show here, and none of
 * the app's others: for a modal, which covers the page's.
 */
function Toasts({ id }: { id?: string }) {
  return (
    <Toaster
      id={id}
      position="top-center"
      style={
        {
          "--normal-bg": "var(--color-surface)",
          "--normal-text": "var(--color-ink)",
          "--normal-border": "var(--color-line)",
          "--border-radius": "var(--radius-xl)",
          fontFamily: "var(--font-sans)",
        } as CSSProperties
      }
      toastOptions={{ classNames: { error: "[&_[data-icon]]:text-danger" } }}
    />
  );
}

export default Toasts;
