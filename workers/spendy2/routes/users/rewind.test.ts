import { exports } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import * as opaque from "@serenity-kit/opaque";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { REWIND_WINDOW_MS } from "../../schemas.ts";
import { chainedParts, concatBytes, loginToken, registerUser } from "../../test/helpers.ts";

beforeAll(() => opaque.ready);
afterEach(() => reset());

const MINUTE_MS = 60 * 1000;

function rewind(token: string | undefined, body: unknown) {
  return exports.default.fetch("http://localhost/api/users/me/rewind", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
}

async function newUser(username = "alice") {
  await registerUser(username);
  return loginToken(username);
}

describe("POST /api/users/me/rewind", () => {
  // Local workerd has no point-in-time recovery: the rewind itself can only
  // be tried on a deployed worker.
  it("is unavailable where the storage can't rewind", async () => {
    const token = await newUser();

    const response = await rewind(token, { time: Date.now() - MINUTE_MS });

    expect(response.status).toBe(501);
    expect(await response.json()).toEqual({ error: "REWIND_UNAVAILABLE" });
  });

  it("leaves everything as it was when it's unavailable", async () => {
    const token = await newUser();
    const parts = await chainedParts({}, {});
    const put = await exports.default.fetch("http://localhost/api/users/me/database/parts", {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "If-None-Match": "*" },
      body: concatBytes(parts),
    });
    expect(put.status).toBe(204);

    await rewind(token, { time: Date.now() - MINUTE_MS });

    const download = await exports.default.fetch("http://localhost/api/users/me/database/parts", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(download.status).toBe(200);
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(concatBytes(parts));
  });

  it.each([
    ["in the future", () => Date.now() + MINUTE_MS],
    ["before the window", () => Date.now() - REWIND_WINDOW_MS - MINUTE_MS],
  ])("rejects a time %s", async (_, time) => {
    const token = await newUser();

    const response = await rewind(token, { time: time() });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "REWIND_TIME_OUT_OF_RANGE" });
  });

  it("takes a time just inside the window", async () => {
    const token = await newUser();

    const response = await rewind(token, { time: Date.now() - REWIND_WINDOW_MS + MINUTE_MS });

    // As far as it can get locally: past the window check.
    expect(response.status).toBe(501);
  });

  it.each([
    ["no time", {}],
    ["a time that isn't a whole number of milliseconds", { time: 1.5 }],
    ["a time that's a date string", { time: new Date().toISOString() }],
  ])("rejects a body with %s", async (_, body) => {
    const token = await newUser();

    const response = await rewind(token, body);

    expect(response.status).toBe(400);
  });

  it("needs a token", async () => {
    const response = await rewind(undefined, { time: Date.now() - MINUTE_MS });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "UNAUTHORIZED" });
  });

  it("needs an active session", async () => {
    const token = await newUser();
    const logout = await exports.default.fetch("http://localhost/api/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(logout.status).toBe(204);

    const response = await rewind(token, { time: Date.now() - MINUTE_MS });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "UNAUTHORIZED" });
  });
});
