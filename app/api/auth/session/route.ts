import { connection } from "next/server";
import { isAuthenticated } from "@/lib/auth/session";
import { isAuthEnabled } from "@/lib/config";
import { unauthorized } from "@/lib/http/errors";
import { withErrors } from "@/lib/http/handler";

/** GET /api/auth/session — 200 when the app may be used, 401 otherwise. */
export const GET = withErrors(async (request: Request) => {
  // Always answer per request: with no APP_PASSWORD at build time the handler would otherwise
  // never touch the request and be prerendered, freezing `authEnabled: false`.
  await connection();
  if (!(await isAuthenticated(request))) return unauthorized();
  return Response.json({ authenticated: true, authEnabled: isAuthEnabled() });
});
