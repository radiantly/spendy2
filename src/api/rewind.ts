import { z } from "zod";

export type RewindResult = { success: true } | { success: false; code: RewindErrorCode };

/**
 * REWIND_TIME_OUT_OF_RANGE: the time is in the future, or older than
 * REWIND_WINDOW_MS. REWIND_UNAVAILABLE: the server can't rewind to it, as a
 * local one can't to any time.
 */
export type RewindErrorCode =
  | "REWIND_TIME_OUT_OF_RANGE"
  | "REWIND_UNAVAILABLE"
  | "UNAUTHORIZED"
  | "REWIND_FAILED";

/** The errors a rewind is answered with that say why. */
const RewindError = z.object({ error: z.enum(["REWIND_TIME_OUT_OF_RANGE", "REWIND_UNAVAILABLE"]) });

/**
 * Rewinds everything the server stores for the user, the database and the
 * sessions, to how it was at `time` (epoch milliseconds). Everything since
 * is replaced, this session too if it began since; rewinding again, to just
 * before this, brings it back. Network failures throw.
 */
export async function rewind(token: string, time: number): Promise<RewindResult> {
  const res = await fetch("/api/users/me/rewind", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ time }),
  });
  if (res.status === 204) return { success: true };
  if (res.status === 401) return { success: false, code: "UNAUTHORIZED" };
  if (res.status === 400 || res.status === 501) {
    const body = RewindError.safeParse(await res.json().catch(() => null));
    if (body.success) return { success: false, code: body.data.error };
  }
  return { success: false, code: "REWIND_FAILED" };
}
