import { cookies } from "next/headers";
import { z } from "zod";
import { createLoginRateLimiter } from "@/lib/auth/loginRateLimit";
import { verifyPassword } from "@/lib/auth/password";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { ConfigError, isAuthEnabled } from "@/lib/config";
import { getClientIp } from "@/lib/http/clientIp";
import { jsonError } from "@/lib/http/errors";
import { parseJsonBody } from "@/lib/http/route";
import { withErrors } from "@/lib/http/handler";

const LoginBody = z.object({ password: z.string().min(1).max(200) });

/** POST /api/auth/login — checks the password and sets the session cookie (FR-1 – FR-4). */
export const POST = withErrors(async (request: Request) => {
  // No APP_PASSWORD: login is turned off, so there is nothing to check.
  if (!isAuthEnabled()) return Response.json({ ok: true, authEnabled: false });

  // Anyone can reach this route, so the body is size-capped like every other one.
  const parsed = await parseJsonBody(request, LoginBody);
  if (!parsed.ok) {
    return parsed.response.status === 413
      ? parsed.response
      : jsonError(400, "invalid_request", "Please enter the password.");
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
});
