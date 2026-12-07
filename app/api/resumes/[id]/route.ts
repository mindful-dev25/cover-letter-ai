import { jsonError } from "@/lib/http/errors";
import { isUuid, parseJsonBody, requireAuth } from "@/lib/http/route";
import { createDraftRepo } from "@/lib/repos/drafts";
import { createResumeRepo } from "@/lib/repos/resumes";
import { ResumeUpdateSchema } from "@/lib/schemas/resume";
import { withErrors } from "@/lib/http/handler";

const notFound = () => jsonError(404, "not_found", "This resume no longer exists.");

/** GET /api/resumes/:id */
export const GET = withErrors(async (request: Request, ctx: RouteContext<"/api/resumes/[id]">) => {
  const denied = await requireAuth(request);
  if (denied) return denied;
  const { id } = await ctx.params;
  const resume = isUuid(id) ? await createResumeRepo().get(id) : null;
  return resume ? Response.json({ resume }) : notFound();
});

/** PATCH /api/resumes/:id — edit label, name, URL or text (FR-10, FR-12 "replace text"). */
export const PATCH = withErrors(
  async (request: Request, ctx: RouteContext<"/api/resumes/[id]">) => {
    const denied = await requireAuth(request);
    if (denied) return denied;
    const { id } = await ctx.params;
    if (!isUuid(id)) return notFound();
    const body = await parseJsonBody(request, ResumeUpdateSchema);
    if (!body.ok) return body.response;
    const resume = await createResumeRepo().update(id, body.data);
    return resume ? Response.json({ resume }) : notFound();
  },
);

/** DELETE /api/resumes/:id (FR-11). */
export const DELETE = withErrors(
  async (request: Request, ctx: RouteContext<"/api/resumes/[id]">) => {
    const denied = await requireAuth(request);
    if (denied) return denied;
    const { id } = await ctx.params;
    const deleted = isUuid(id) && (await createResumeRepo().delete(id));
    if (!deleted) return notFound();
    // Past drafts keep their copies of the name and URL; only the link is cleared.
    await createDraftRepo().detachResume(id);
    return new Response(null, { status: 204 });
  },
);
