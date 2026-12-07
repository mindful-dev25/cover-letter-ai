import { jsonError } from "@/lib/http/errors";
import { isUuid, parseJsonBody, requireViewer } from "@/lib/http/route";
import { draftRepoFor } from "@/lib/repos/drafts";
import { resumeRepoFor } from "@/lib/repos/resumes";
import { ResumeUpdateSchema } from "@/lib/schemas/resume";
import { withErrors } from "@/lib/http/handler";

const notFound = () => jsonError(404, "not_found", "This resume no longer exists.");

/** GET /api/resumes/:id */
export const GET = withErrors(async (request: Request, ctx: RouteContext<"/api/resumes/[id]">) => {
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  const resume = isUuid(id) ? await resumeRepoFor(auth.viewer).get(id) : null;
  return resume ? Response.json({ resume }) : notFound();
});

/** PATCH /api/resumes/:id — edit label, name, URL or text (FR-10, FR-12 "replace text"). */
export const PATCH = withErrors(
  async (request: Request, ctx: RouteContext<"/api/resumes/[id]">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    if (!isUuid(id)) return notFound();
    const body = await parseJsonBody(request, ResumeUpdateSchema);
    if (!body.ok) return body.response;
    const resume = await resumeRepoFor(auth.viewer).update(id, body.data);
    return resume ? Response.json({ resume }) : notFound();
  },
);

/** DELETE /api/resumes/:id (FR-11). */
export const DELETE = withErrors(
  async (request: Request, ctx: RouteContext<"/api/resumes/[id]">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    const deleted = isUuid(id) && (await resumeRepoFor(auth.viewer).delete(id));
    if (!deleted) return notFound();
    // Past drafts keep their copies of the name and URL; only the link is cleared.
    await draftRepoFor(auth.viewer).detachResume(id);
    return new Response(null, { status: 204 });
  },
);
