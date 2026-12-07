import { requireAuth } from "@/lib/http/route";
import { createDraftRepo } from "@/lib/repos/drafts";
import { withErrors } from "@/lib/http/handler";

/** GET /api/drafts — the History list: draft summaries, newest first (FR-40). */
export const GET = withErrors(async (request: Request) => {
  const denied = await requireAuth(request);
  if (denied) return denied;
  return Response.json({ drafts: await createDraftRepo().list() });
});
