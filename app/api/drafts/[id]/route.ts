import { jsonError } from "@/lib/http/errors";
import { isUuid, requireAuth } from "@/lib/http/route";
import { createDraftRepo } from "@/lib/repos/drafts";
import { withErrors } from "@/lib/http/handler";

/** GET /api/drafts/:id — one draft with all its versions. */
export const GET = withErrors(async (request: Request, ctx: RouteContext<"/api/drafts/[id]">) => {
  const denied = await requireAuth(request);
  if (denied) return denied;
  const { id } = await ctx.params;
  const draft = isUuid(id) ? await createDraftRepo().get(id) : null;
  return draft
    ? Response.json({ draft })
    : jsonError(404, "not_found", "This draft no longer exists.");
});

/** DELETE /api/drafts/:id — removes the draft and its History entry (FR-41). */
export const DELETE = withErrors(
  async (request: Request, ctx: RouteContext<"/api/drafts/[id]">) => {
    const denied = await requireAuth(request);
    if (denied) return denied;
    const { id } = await ctx.params;
    const deleted = isUuid(id) && (await createDraftRepo().delete(id));
    return deleted
      ? new Response(null, { status: 204 })
      : jsonError(404, "not_found", "This draft no longer exists.");
  },
);
