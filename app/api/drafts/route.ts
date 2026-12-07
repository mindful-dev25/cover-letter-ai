import { requireViewer } from "@/lib/http/route";
import { draftRepoFor } from "@/lib/repos/drafts";
import { withErrors } from "@/lib/http/handler";

/** GET /api/drafts — the History list: draft summaries, newest first (FR-40). */
export const GET = withErrors(async (request: Request) => {
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  return Response.json({ drafts: await draftRepoFor(auth.viewer).list() });
});
