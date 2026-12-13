import { useEffect, useId, useState, type FormEvent } from "react";
import { rewind, type RewindErrorCode } from "../../api/rewind.ts";
import { useAuth } from "../../auth/useAuth.ts";
import { useDatabase } from "../../db/useDatabase.ts";
import { REWIND_WINDOW_MS } from "../../../workers/spendy2/schemas.ts";

/** What's said of a rewind that failed; one that's UNAUTHORIZED logs out instead. */
const FAILURES: Record<Exclude<RewindErrorCode, "UNAUTHORIZED">, string> = {
  REWIND_TIME_OUT_OF_RANGE: "Pick a time in the last 30 days.",
  REWIND_UNAVAILABLE: "Rewinding to the specified time is not possible.",
  REWIND_FAILED: "Couldn't rewind. Try again.",
};

const whenFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

/** `time`, in epoch milliseconds, as a datetime-local input's value: local time, to the minute. */
function inputValue(time: number) {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60 * 1000).toISOString().slice(0, 16);
}

const rewindClass =
  "inline-flex h-9 items-center rounded-full bg-danger px-4 text-sm font-medium text-white transition outline-none focus-visible:ring-3 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface enabled:hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60";

/**
 * How far before now the time the note says to undo to is: a minute, so it's
 * before the rewind, though the minute shown may be the one it's made in.
 */
const UNDO_LEAD_MS = 60_000;

/** The time now, in epoch milliseconds, kept to the minute: it changes as each minute starts. */
function useMinute() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      timer = setTimeout(
        () => {
          setNow(Date.now());
          tick();
        },
        60_000 - (Date.now() % 60_000),
      );
    };
    tick();
    return () => clearTimeout(timer);
  }, []);
  return now;
}

/**
 * The settings' time machine: rewinds everything the server stores for the
 * user to a time in the last 30 days, then reloads the page to show it,
 * throwing away any unsaved changes with everything else since.
 */
function TimeMachineSection() {
  const { state, endSession } = useAuth();
  const { reloadDiscardingChanges } = useDatabase();
  const inputId = useId();
  const hintId = useId();
  // A rewind to now undoes one made after it. The server checks the window again.
  const now = useMinute();
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  if (state.status !== "authenticated") throw new Error("The time machine needs a session");
  const { session } = state;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(null);
    setPending(true);
    try {
      // Required, so the browser only submits it with a time.
      const result = await rewind(session.token, new Date(value).getTime());
      // Unsaved changes go with everything else since the time picked.
      if (result.success) return reloadDiscardingChanges();
      if (result.code === "UNAUTHORIZED") return endSession(session);
      setFailure(FAILURES[result.code]);
    } catch {
      setFailure(FAILURES.REWIND_FAILED);
    }
    setPending(false);
  }

  return (
    <div className="flex max-w-md flex-col gap-4 text-sm">
      <p>
        Our engineers were so preoccupied with whether they could, they didn't stop to think if they
        should. Use this feature with caution.
      </p>
      <p>
        All data pertaining to the user will be replaced with what existed at the datetime specified
        below. To undo this change, use the time machine to travel to the current time (
        {whenFormat.format(now - UNDO_LEAD_MS)}).
      </p>
      <form onSubmit={submit} className="flex flex-col gap-1.5">
        <label htmlFor={inputId} className="font-medium">
          Go back to
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <input
            id={inputId}
            type="datetime-local"
            required
            min={inputValue(now - REWIND_WINDOW_MS)}
            max={inputValue(now)}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setFailure(null);
            }}
            disabled={pending}
            aria-describedby={hintId}
            className="font-display h-9 w-60 rounded-md border border-line bg-field px-2 text-ink focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60"
          />
          <button type="submit" disabled={pending} className={rewindClass}>
            {pending ? "Submitting…" : "Submit"}
          </button>
        </div>
        <p id={hintId} className="text-xs text-ink-muted">
          Any time in the last 30 days.
        </p>
      </form>
      {failure !== null && (
        <p role="alert" className="text-danger">
          {failure}
        </p>
      )}
    </div>
  );
}

export default TimeMachineSection;
