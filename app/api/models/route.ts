import { listModels } from "@/lib/claude/models";
import { withErrors } from "@/lib/http/handler";
import { requireViewer } from "@/lib/http/route";

/** GET /api/models — the Claude models to choose from, newest first (FR-13, CL-2). */
export const GET = withErrors(async (request: Request) => {
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  return Response.json(await listModels());
});
