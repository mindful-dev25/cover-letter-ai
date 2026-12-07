import { parseJsonBody, requireViewer } from "@/lib/http/route";
import { resumeRepoFor } from "@/lib/repos/resumes";
import { ResumeCreateSchema } from "@/lib/schemas/resume";
import { withErrors } from "@/lib/http/handler";

/** GET /api/resumes — all resumes, newest first (FR-9). */
export const GET = withErrors(async (request: Request) => {
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  return Response.json({ resumes: await resumeRepoFor(auth.viewer).list() });
});

/** POST /api/resumes — save extracted text + file name + profile (FR-6, FR-8). */
export const POST = withErrors(async (request: Request) => {
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  const body = await parseJsonBody(request, ResumeCreateSchema);
  if (!body.ok) return body.response;
  const resume = await resumeRepoFor(auth.viewer).create(body.data);
  return Response.json({ resume }, { status: 201 });
});
