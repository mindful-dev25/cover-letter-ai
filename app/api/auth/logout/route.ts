import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/auth/session";

/** POST /api/auth/logout — clears the session cookie (FR-3). */
export async function POST() {
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
