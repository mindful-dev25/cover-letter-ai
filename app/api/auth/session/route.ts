import { isAuthenticated } from "@/lib/auth/session";
import { isAuthEnabled } from "@/lib/config";
import { unauthorized } from "@/lib/http/errors";

/** GET /api/auth/session — 200 when the app may be used, 401 otherwise. */
export async function GET(request: Request) {
  if (!(await isAuthenticated(request))) return unauthorized();
  return Response.json({ authenticated: true, authEnabled: isAuthEnabled() });
}
