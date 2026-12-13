import { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import { createAuthenticatedRoute } from "../../middleware/requireAuth.ts";
import { fixedResponse } from "../../openapi.ts";

export const rewindTag = {
  name: "Time Machine",
  description: "Go back in time!",
};

const rewind = new OpenAPIHono<{ Bindings: Env }>();

const rewindUser = createAuthenticatedRoute({
  method: "post",
  path: "/rewind",
  tags: [rewindTag.name],
  summary: "Rewind",
  description: `All data pertaining to the user on the server is replaced by what existed at the specified timestamp. This includes the encrypted database, but is also inclusive of settings and account details.
  
  This API may not need to be used. The [Database API](#tag/database) stores changesets by default, so a fixed version of the database can be reuploaded via the [PUT API](#tag/database/PUT/api/users/me/database/parts) with any offending changesets removed.`,
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            time: z.int().nonnegative().meta({
              description:
                "Timestamp to rewind to. Must be within the last 30 days. In milliseconds.",
            }),
          }),
        },
      },
    },
  },
  errors: ["REWIND_TIME_OUT_OF_RANGE", "REWIND_UNAVAILABLE"],
  responses: {
    204: { description: "Operation successful." },
  },
});

rewind.openapi(rewindUser, async (c) => {
  const userStore = c.env.USER.getByName(c.var.username);
  const result = await userStore.rewind(c.var.sessionId, c.req.valid("json").time);
  if (!result.success) return fixedResponse(c, result.code);
  return fixedResponse(c, "NO_CONTENT");
});

export default rewind;
