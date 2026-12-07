import { requireAuth } from "@/lib/http/route";
import { createDraftRepo } from "@/lib/repos/drafts";

/** GET /api/drafts — the History list: draft summaries, newest first (FR-40). */
export async function GET(request: Request) {
  const denied = await requireAuth(request);
  if (denied) return denied;
  return Response.json({ drafts: await createDraftRepo().list() });
}
