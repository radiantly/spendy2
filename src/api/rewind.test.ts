import { reset } from "cloudflare:test";
import * as opaque from "@serenity-kit/opaque";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { REWIND_WINDOW_MS } from "../../workers/spendy2/schemas.ts";
import {
  forwardFetchToWorker,
  loginToken,
  registerUser,
} from "../../workers/spendy2/test/helpers.ts";
import { TOKEN } from "../test/fixtures.ts";
import { rewind } from "./rewind.ts";

const MINUTE_MS = 60 * 1000;

let token: string;

beforeAll(() => opaque.ready);
beforeEach(async () => {
  forwardFetchToWorker();
  await registerUser("alice");
  token = await loginToken("alice");
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await reset();
});

describe("rewind", () => {
  // Local workerd has no point-in-time recovery.
  it("reports a server that can't rewind as unavailable", async () => {
    expect(await rewind(token, Date.now() - MINUTE_MS)).toEqual({
      success: false,
      code: "REWIND_UNAVAILABLE",
    });
  });

  it("reports a time the server won't rewind to", async () => {
    expect(await rewind(token, Date.now() + MINUTE_MS)).toEqual({
      success: false,
      code: "REWIND_TIME_OUT_OF_RANGE",
    });
    expect(await rewind(token, Date.now() - REWIND_WINDOW_MS - MINUTE_MS)).toEqual({
      success: false,
      code: "REWIND_TIME_OUT_OF_RANGE",
    });
  });

  it("reports a session that isn't active as unauthorized", async () => {
    // Well-formed, but for a session alice never had.
    expect(await rewind(TOKEN, Date.now() - MINUTE_MS)).toEqual({
      success: false,
      code: "UNAUTHORIZED",
    });
  });

  it("succeeds on a 204", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));

    expect(await rewind(token, Date.now() - MINUTE_MS)).toEqual({ success: true });
  });

  it.each([
    ["an error it doesn't know", 400, JSON.stringify({ error: "INVALID_REQUEST" })],
    ["a body that isn't JSON", 501, "Not Implemented"],
    ["another status", 500, ""],
  ])("fails without saying why on %s", async (_, status, body) => {
    vi.stubGlobal("fetch", async () => new Response(body, { status }));

    expect(await rewind(token, Date.now() - MINUTE_MS)).toEqual({
      success: false,
      code: "REWIND_FAILED",
    });
  });

  it("throws when the network fails", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });

    await expect(rewind(token, Date.now() - MINUTE_MS)).rejects.toThrow("Failed to fetch");
  });
});
