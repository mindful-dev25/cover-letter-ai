import { listModels } from "@/lib/claude/models";
import { withErrors } from "@/lib/http/handler";
import { requireViewer } from "@/lib/http/route";
import type { ModelList } from "@/lib/schemas/draft";

/** GET /api/models — the Claude models this viewer can choose from (FR-13, CL-2). */
export const GET = withErrors(async (request: Request) => {
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  return Response.json({ models: await listModels(auth.viewer) } satisfies ModelList);
});
