import { beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  appendDatabasePart,
  downloadDatabase,
  downloadDatabasePart,
  replaceDatabase,
} from "../../api/database.ts";
import { rewind } from "../../api/rewind.ts";
import { loadSession } from "../../lib/session.ts";
import { reloadPage } from "../../lib/reload.ts";
import { TOKEN } from "../../test/fixtures.ts";
import { renderApp } from "../../test/renderAuthPage.tsx";
import { loggedIn, storedDatabase, UPLOADED } from "../../test/storedDatabase.ts";
import { REWIND_WINDOW_MS } from "../../../workers/spendy2/schemas.ts";

vi.mock("../../api/database.ts", () => ({
  downloadDatabase: vi.fn(),
  downloadDatabasePart: vi.fn(),
  replaceDatabase: vi.fn(),
  appendDatabasePart: vi.fn(),
}));
vi.mock("../../api/databaseUpdates.ts", () => ({ watchDatabase: vi.fn() }));
vi.mock("../../api/rewind.ts", () => ({ rewind: vi.fn() }));
vi.mock("../../lib/reload.ts", () => ({ reloadPage: vi.fn() }));

const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  vi.mocked(downloadDatabase).mockReset();
  vi.mocked(downloadDatabasePart).mockReset();
  vi.mocked(replaceDatabase).mockReset();
  vi.mocked(replaceDatabase).mockResolvedValue(UPLOADED);
  vi.mocked(appendDatabasePart).mockReset();
  vi.mocked(appendDatabasePart).mockResolvedValue(UPLOADED);
  vi.mocked(rewind).mockReset();
  vi.mocked(rewind).mockResolvedValue({ success: true });
  vi.mocked(reloadPage).mockReset();
  await page.viewport(1280, 800);
});

const settings = () => page.getByRole("dialog", { name: "Settings" });
const timeField = () => settings().getByLabelText("Go back to");
const submitButton = () => settings().getByRole("button", { name: "Submit" });

/** `time` as a datetime-local input takes it: local time, to the minute. */
function inputValue(time: number) {
  const date = new Date(time);
  const pad = (part: number) => String(part).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** Two days ago, to the minute, as the input takes it and as the server is sent it. */
function twoDaysAgo() {
  const value = inputValue(Date.now() - 2 * DAY_MS);
  return { value, time: new Date(value).getTime() };
}

/**
 * Logged in on the transactions page, with a category to rename, and the
 * settings opened from the avatar's menu, on the time machine.
 */
async function opened() {
  await loggedIn(await storedDatabase("INSERT INTO categories VALUES ('Food', NULL)"));
  const app = await renderApp("/transactions");
  // The page takes no clicks while the avatar's menu grows or shrinks.
  const startViewTransition = vi.spyOn(document, "startViewTransition");
  const transitionEnds = () =>
    (startViewTransition.mock.results.at(-1)!.value as ViewTransition).finished;
  await userEvent.click(page.getByRole("button", { name: "Logged in as alice" }));
  await transitionEnds();
  await userEvent.click(page.getByRole("button", { name: "Settings" }));
  await transitionEnds();
  startViewTransition.mockRestore();
  await userEvent.click(settings().getByRole("button", { name: "Time machine" }));
  await expect.element(timeField()).toBeVisible();
  return app;
}

const whenFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
/** What says how to undo a rewind, when it's `now`: it says a minute before. */
const undoNote = (now: number) =>
  settings().getByText(
    `To undo this change, use the time machine to travel to the current time (${whenFormat.format(now - 60_000)}).`,
    { exact: false },
  );

/** As `opened`, with a category renamed in the settings, and not saved. */
async function openedWithUnsavedChanges() {
  await opened();
  await userEvent.click(settings().getByRole("button", { name: "Categories" }));
  const name = settings().getByRole("textbox", { name: "Name of Food", exact: true });
  await userEvent.fill(name, "Groceries");
  await userEvent.keyboard("{Enter}");
  await userEvent.click(settings().getByRole("button", { name: "Time machine" }));
}

/** Whether the browser would ask before the page is left. */
function asksBeforeLeaving() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Picks two days ago, and submits it. */
async function rewindToTwoDaysAgo() {
  const picked = twoDaysAgo();
  await userEvent.fill(timeField(), picked.value);
  await userEvent.click(submitButton());
  return picked;
}

describe("the time machine", () => {
  it("takes a time in the last 30 days", async () => {
    const before = Date.now();
    await opened();
    const after = Date.now();

    const field = timeField().element() as HTMLInputElement;
    expect(field.type).toBe("datetime-local");
    expect(field.required).toBe(true);
    expect([inputValue(before - REWIND_WINDOW_MS), inputValue(after - REWIND_WINDOW_MS)]).toContain(
      field.min,
    );
    expect([inputValue(before), inputValue(after)]).toContain(field.max);
  });

  // The browser says what's missing, as it does for any required field.
  it("leaves it to the browser to ask for a time when none is picked", async () => {
    await opened();

    await userEvent.click(submitButton());

    expect((timeField().element() as HTMLInputElement).validity.valueMissing).toBe(true);
    expect(rewind).not.toHaveBeenCalled();
  });

  it("rewinds to the time picked as it's submitted, then reloads the page", async () => {
    await opened();

    const { time } = await rewindToTwoDaysAgo();

    expect(rewind).toHaveBeenCalledWith(TOKEN, time);
    await expect.poll(() => vi.mocked(reloadPage).mock.calls.length).toBe(1);
  });

  it("says how to undo it: by travelling to a minute ago", async () => {
    const before = Date.now();
    await opened();
    const after = Date.now();

    // The minute may have turned while it opened.
    await expect.poll(() => undoNote(before).query() ?? undoNote(after).query()).not.toBeNull();
  });

  it("keeps the time it says to undo to as the minutes go by, and the window with it", async () => {
    await opened();
    // Shown again, the section starts its clock on the fake timers.
    await userEvent.click(settings().getByRole("button", { name: "Categories" }));
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      const start = new Date(2026, 11, 13, 14, 46, 30).getTime();
      vi.setSystemTime(start);
      await userEvent.click(settings().getByRole("button", { name: "Time machine" }));
      // 2:46:30 PM: a minute before is 2:45. Checked at once, as the matchers
      // that retry wait on the timers faked here.
      await expect.element(undoNote(start)).toBeVisible();
      expect(undoNote(start).element().textContent).toContain("(Dec 13, 2026, 2:45 PM)");

      // As the next minute starts.
      vi.advanceTimersByTime(30_000);

      await expect.element(undoNote(start + 30_000)).toBeVisible();
      expect(undoNote(start + 30_000).element().textContent).toContain("(Dec 13, 2026, 2:46 PM)");
      expect((timeField().element() as HTMLInputElement).max).toBe("2026-12-13T14:47");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the field where it is, and its size, as a time is entered and submitted", async () => {
    await opened();
    vi.mocked(rewind).mockReturnValue(new Promise(() => {}));
    const box = () => {
      const { x, y, width, height } = timeField().element().getBoundingClientRect();
      return { x, y, width, height };
    };
    const empty = box();

    await userEvent.fill(timeField(), twoDaysAgo().value);
    expect(box()).toEqual(empty);

    await userEvent.click(submitButton());
    await expect.element(timeField()).toBeDisabled();
    expect(box()).toEqual(empty);
  });

  it("says it's submitting while it waits", async () => {
    await opened();
    vi.mocked(rewind).mockReturnValue(new Promise(() => {}));

    await rewindToTwoDaysAgo();

    await expect.element(settings().getByRole("button", { name: "Submitting…" })).toBeDisabled();
    await expect.element(timeField()).toBeDisabled();
  });

  it.each([
    ["a time it won't rewind to", "REWIND_TIME_OUT_OF_RANGE", "Pick a time in the last 30 days."],
    [
      "a time the server can't rewind to",
      "REWIND_UNAVAILABLE",
      "Rewinding to the specified time is not possible.",
    ],
    ["a failure it can't explain", "REWIND_FAILED", "Couldn't rewind. Try again."],
  ] as const)("says so, and doesn't reload, on %s", async (_, code, message) => {
    await opened();
    vi.mocked(rewind).mockResolvedValue({ success: false, code });

    await rewindToTwoDaysAgo();

    await expect.element(settings().getByRole("alert")).toHaveTextContent(message);
    await expect.element(submitButton()).toBeEnabled();
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it("says so when the network fails", async () => {
    await opened();
    vi.mocked(rewind).mockRejectedValue(new TypeError("Failed to fetch"));

    await rewindToTwoDaysAgo();

    await expect
      .element(settings().getByRole("alert"))
      .toHaveTextContent("Couldn't rewind. Try again.");
  });

  it("clears what it said once another time is picked", async () => {
    await opened();
    vi.mocked(rewind).mockResolvedValue({ success: false, code: "REWIND_FAILED" });
    await rewindToTwoDaysAgo();
    await expect.element(settings().getByRole("alert")).toBeVisible();

    await userEvent.fill(timeField(), inputValue(Date.now() - 3 * DAY_MS));

    await expect.element(settings().getByRole("alert")).not.toBeInTheDocument();
  });

  it("logs out when the session has ended", async () => {
    const { router } = await opened();
    vi.mocked(rewind).mockResolvedValue({ success: false, code: "UNAUTHORIZED" });

    await rewindToTwoDaysAgo();

    await expect.poll(() => router.state.location.pathname).toBe("/login");
    await expect.poll(() => loadSession()).toBeNull();
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it("rewinds with unsaved changes, throwing them away without the browser asking", async () => {
    await openedWithUnsavedChanges();
    await expect.poll(asksBeforeLeaving).toBe(true);

    const { time } = await rewindToTwoDaysAgo();

    expect(rewind).toHaveBeenCalledWith(TOKEN, time);
    await expect.poll(() => vi.mocked(reloadPage).mock.calls.length).toBe(1);
    expect(asksBeforeLeaving()).toBe(false);
  });

  it("keeps the browser asking before leaving when the rewind fails", async () => {
    await openedWithUnsavedChanges();
    vi.mocked(rewind).mockResolvedValue({ success: false, code: "REWIND_FAILED" });

    await rewindToTwoDaysAgo();

    await expect.element(settings().getByRole("alert")).toBeVisible();
    expect(asksBeforeLeaving()).toBe(true);
  });
});
