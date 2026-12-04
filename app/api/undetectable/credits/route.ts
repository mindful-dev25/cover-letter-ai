import { requireAuth } from "@/lib/http/route";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { undetectableErrorResponse } from "@/lib/undetectable/route";

/** GET /api/undetectable/credits — the Undetectable AI credit balance for Settings (FR-27). */
export async function GET(request: Request) {
  const denied = await requireAuth(request);
  if (denied) return denied;
  try {
    return Response.json(await getUndetectableClient().getCredits());
  } catch (error) {
    return undetectableErrorResponse(error);
  }
}
