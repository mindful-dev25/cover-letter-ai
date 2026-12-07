import { isAuthEnabled } from "@/lib/config";
import { requireViewer } from "@/lib/http/route";
import { withErrors } from "@/lib/http/handler";

/**
 * GET /api/auth/session — who is using the app: the owner (logged in with the password) or a
 * guest, and whether logging in is possible at all.
 */
export const GET = withErrors(async (request: Request) => {
  // requireViewer also answers per request: with no APP_PASSWORD at build time the handler
  // would otherwise be prerendered, freezing `authEnabled: false`.
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  return Response.json({ role: auth.viewer.kind, authEnabled: isAuthEnabled() });
});
