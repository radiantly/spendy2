import type { CSSProperties } from "react";
import { Toaster } from "sonner";

/**
 * Where the app's notifications show: at the top, clear of what floats at
 * the bottom of the page. sonner themes them through CSS variables, which
 * are pointed at ours.
 */
function Toasts() {
  return (
    <Toaster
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
