import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { withErrors } from "@/lib/http/handler";

/** POST /api/auth/logout — clears the session cookie (FR-3). */
export const POST = withErrors(async () => {
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ ok: true });
});
