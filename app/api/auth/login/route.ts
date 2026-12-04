import { cookies } from "next/headers";
import { z } from "zod";
import { createLoginRateLimiter } from "@/lib/auth/loginRateLimit";
import { verifyPassword } from "@/lib/auth/password";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { ConfigError, isAuthEnabled } from "@/lib/config";
import { getClientIp } from "@/lib/http/clientIp";
import { jsonError } from "@/lib/http/errors";

const LoginBody = z.object({ password: z.string().min(1).max(200) });

/** POST /api/auth/login — checks the password and sets the session cookie (FR-1 – FR-4). */
export async function POST(request: Request) {
  // No APP_PASSWORD: login is turned off, so there is nothing to check.
  if (!isAuthEnabled()) return Response.json({ ok: true, authEnabled: false });

  const parsed = LoginBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return jsonError(400, "invalid_request", "Please enter the password.");
  }

  try {
    const ip = getClientIp(request.headers);
    const limiter = createLoginRateLimiter();

    const check = await limiter.check(ip);
    if (!check.allowed) {
      const minutes = Math.ceil(check.retryAfterSeconds / 60);
      return jsonError(
        429,
        "too_many_attempts",
        `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
        { retryAfterSeconds: check.retryAfterSeconds },
        { headers: { "Retry-After": String(check.retryAfterSeconds) } },
      );
    }

    if (!verifyPassword(parsed.data.password)) {
      const attemptsLeft = await limiter.recordFailure(ip);
      return jsonError(401, "invalid_password", "Wrong password.", { attemptsLeft });
    }

    await limiter.clear(ip);
    (await cookies()).set(SESSION_COOKIE, await createSessionToken(), sessionCookieOptions());
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`Login is not configured: ${error.message}`);
      return jsonError(500, "not_configured", "Login is not set up on the server yet.");
    }
    throw error;
  }
}
