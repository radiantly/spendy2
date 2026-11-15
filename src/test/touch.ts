/**
 * A finger on the touch screen, step by step, for tests of dragging by
 * touch. Coordinates are in the test page's viewport, like
 * `getBoundingClientRect()`. Chromium only (see vitest.config.ts).
 */

import { commands, server } from "vitest/browser";
import type { Point } from "../pages/transactions/useMouseDrag.ts";

declare module "vitest/browser" {
  interface BrowserCommands {
    touch: (action: "start" | "move" | "end", x: number, y: number) => Promise<void>;
  }
}

export const touch = {
  start: ({ x, y }: Point) => commands.touch("start", x, y),
  move: ({ x, y }: Point) => commands.touch("move", x, y),
  end: () => commands.touch("end", 0, 0),
};

/** Whether the browser the tests run in can be touched (see `touch`). */
export const canTouch = server.browser === "chromium";
