import { requireOwner } from "@/lib/http/route";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { undetectableErrorResponse } from "@/lib/undetectable/route";
import { withErrors } from "@/lib/http/handler";

/** GET /api/undetectable/credits — the Undetectable AI credit balance for Settings (FR-27). */
export const GET = withErrors(async (request: Request) => {
  const auth = await requireOwner(request);
  if (!auth.ok) return auth.response;
  try {
    return Response.json(await getUndetectableClient().getCredits());
  } catch (error) {
    return undetectableErrorResponse(error);
  }
});
