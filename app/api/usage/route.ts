import { getClientIp } from "@/lib/http/clientIp";
import { requireAuth } from "@/lib/http/route";
import { createDailyLimit } from "@/lib/limits/dailyLimit";
import { withErrors } from "@/lib/http/handler";

/** GET /api/usage — drafts left today for the caller's IP (FR-46). */
export const GET = withErrors(async (request: Request) => {
  const denied = await requireAuth(request);
  if (denied) return denied;
  return Response.json(await createDailyLimit().check(getClientIp(request.headers)));
});
