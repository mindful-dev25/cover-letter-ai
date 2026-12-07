import { parseJsonBody, requireAuth } from "@/lib/http/route";
import { createResumeRepo } from "@/lib/repos/resumes";
import { ResumeCreateSchema } from "@/lib/schemas/resume";
import { withErrors } from "@/lib/http/handler";

/** GET /api/resumes — all resumes, newest first (FR-9). */
export const GET = withErrors(async (request: Request) => {
  const denied = await requireAuth(request);
  if (denied) return denied;
  return Response.json({ resumes: await createResumeRepo().list() });
});

/** POST /api/resumes — save extracted text + file name + profile (FR-6, FR-8). */
export const POST = withErrors(async (request: Request) => {
  const denied = await requireAuth(request);
  if (denied) return denied;
  const body = await parseJsonBody(request, ResumeCreateSchema);
  if (!body.ok) return body.response;
  const resume = await createResumeRepo().create(body.data);
  return Response.json({ resume }, { status: 201 });
});
