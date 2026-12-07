import { getClientIp } from "@/lib/http/clientIp";
import { requireViewer } from "@/lib/http/route";
import { createAllowance } from "@/lib/limits/dailyLimit";
import { withErrors } from "@/lib/http/handler";

/** GET /api/usage — what's left today: a guest's drafts and revisions, or unlimited (FR-46). */
export const GET = withErrors(async (request: Request) => {
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  return Response.json(await createAllowance(auth.viewer, getClientIp(request.headers)).check());
});
