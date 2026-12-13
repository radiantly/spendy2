import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { IconType } from "react-icons";
import {
  FaBuildingColumns,
  FaChevronLeft,
  FaChevronRight,
  FaClockRotateLeft,
  FaCoins,
  FaKey,
  FaTags,
  FaXmark,
} from "react-icons/fa6";
import Toasts from "../../components/Toasts.tsx";
import CategoriesSection from "./CategoriesSection.tsx";
import TimeMachineSection from "./TimeMachineSection.tsx";
import { SETTINGS_TOASTER } from "./toaster.ts";

type Section = {
  label: string;
  icon: IconType;
  /** Under its heading: what it's for. */
  summary: string;
  /** Absent for a section that's still to come, which is listed as coming soon. */
  content?: ReactNode;
};

const SECTIONS: readonly Section[] = [
  {
    label: "Categories",
    icon: FaTags,
    summary: "Reorder or rename categories.",
    content: <CategoriesSection />,
  },
  { label: "Currencies", icon: FaCoins, summary: "Add a currency the app doesn't know." },
  { label: "Accounts", icon: FaBuildingColumns, summary: "Your accounts, and how they're shown." },
  { label: "Sessions", icon: FaKey, summary: "Sign out everywhere else you're logged in." },
  {
    label: "Time machine",
    icon: FaClockRotateLeft,
    summary: "Go back in time.",
    content: <TimeMachineSection />,
  },
];

/**
 * The settings, over the page: their sections listed at the left, the
 * picked one's content beside them. On a phone there's room for one or the
 * other: the list first, then the section picked from it, with a way back.
 * Shown as it mounts; Escape, its close button and a press outside it close
 * it, which `onClose` is told of.
 */
function SettingsModal({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState(0);
  // On a phone: whether the picked section shows, rather than the list.
  const [entered, setEntered] = useState(false);
  // Whether the latest press began on the backdrop.
  const pressedOutsideRef = useRef(false);
  const titleId = useId();
  const section = SECTIONS[picked]!;
  // Before it's painted. Unmounting it takes it down.
  useLayoutEffect(() => dialogRef.current!.showModal(), []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      // On the backdrop: the content fills the dialog. Only a press both
      // begun and ended there: one begun inside (a drag, or selecting a
      // name) and let go outside is clicked on the dialog too.
      onPointerDown={(event) => (pressedOutsideRef.current = event.target === event.currentTarget)}
      onClick={(event) =>
        event.target === event.currentTarget &&
        pressedOutsideRef.current &&
        event.currentTarget.close()
      }
      className="m-auto h-[min(40rem,100dvh-2rem)] w-[min(56rem,100vw-2rem)] max-w-none overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-lg backdrop:bg-black/40"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center gap-2 border-b border-line py-3 pr-3 pl-5">
          <h2 id={titleId} className="flex-1 font-display text-lg font-semibold">
            Settings
          </h2>
          <button
            type="button"
            aria-label="Close settings"
            onClick={() => dialogRef.current!.close()}
            className="grid size-8 place-items-center rounded-full text-ink-muted hover:bg-field hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
          >
            <FaXmark aria-hidden />
          </button>
        </header>
        <div className="flex min-h-0 flex-1">
          <nav
            aria-label="Settings"
            className={`w-full shrink-0 overflow-y-auto border-line p-3 sm:block sm:w-52 sm:border-r ${
              entered ? "hidden" : ""
            }`}
          >
            <ul className="flex flex-col gap-0.5 text-sm">
              {SECTIONS.map(({ label, icon: Icon, content }, index) => (
                <li key={label}>
                  <button
                    type="button"
                    aria-current={index === picked ? "page" : undefined}
                    onClick={() => {
                      setPicked(index);
                      setEntered(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-start hover:bg-field focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus sm:py-1.5 sm:aria-[current]:bg-field sm:aria-[current]:font-medium"
                  >
                    <Icon aria-hidden className="shrink-0 text-base text-ink-muted" />
                    <span className="flex-1">{label}</span>
                    {content === undefined && <SoonBadge />}
                    <FaChevronRight aria-hidden className="text-xs text-ink-muted sm:hidden" />
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <section
            aria-label={section.label}
            // Positioned: what's placed out of sight in it (labels only read
            // aloud) scrolls with it, rather than making the dialog scroll.
            className={`relative min-w-0 flex-1 overflow-y-auto p-5 sm:block ${entered ? "" : "hidden"}`}
          >
            <button
              type="button"
              onClick={() => setEntered(false)}
              className="mb-3 -ml-2 flex items-center gap-2 rounded-md px-2 py-1 text-sm text-ink-muted hover:bg-field focus-visible:outline-2 focus-visible:outline-focus sm:hidden"
            >
              <FaChevronLeft aria-hidden className="text-xs" />
              Settings
            </button>
            <h3 className="flex items-center gap-2 font-semibold">
              {section.label}
              {section.content === undefined && <SoonBadge />}
            </h3>
            <p className="mt-1 mb-4 text-sm text-ink-muted">{section.summary}</p>
            {section.content ?? <p className="text-sm text-ink-muted">This is coming soon.</p>}
          </section>
        </div>
      </div>
      {/* In the dialog, so they show over it (see toaster.ts). */}
      <Toasts id={SETTINGS_TOASTER} />
    </dialog>
  );
}

/** Marks a section that's still to come. */
function SoonBadge() {
  return (
    <span className="rounded-full bg-field px-2 py-0.5 text-xs font-normal text-ink-muted">
      Soon
    </span>
  );
}

export default SettingsModal;
