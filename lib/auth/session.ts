import { createHash } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { getAppPassword, isAuthEnabled } from "@/lib/config";
import { getSessionSecret } from "./sessionSecret";

export const SESSION_COOKIE = "cla_session";
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days (FR-2)

const SUBJECT = "owner";
const ALGORITHM = "HS256";

const secretKey = async () => new TextEncoder().encode(await getSessionSecret());

/**
 * Short fingerprint of the current password. Stored in the token so changing APP_PASSWORD
 * logs out every existing session.
 */
async function passwordVersion(): Promise<string> {
  return createHash("sha256")
    .update(`${await getSessionSecret()}:${getAppPassword() ?? ""}`)
    .digest("hex")
    .slice(0, 16);
}

export async function createSessionToken(): Promise<string> {
  return new SignJWT({ pv: await passwordVersion() })
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(SUBJECT)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(await secretKey());
}

/** True if the token is signed by us, unexpired, and issued for the current password. */
export async function verifySessionToken(token: string | undefined | null): Promise<boolean> {
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, await secretKey(), {
      algorithms: [ALGORITHM],
      subject: SUBJECT,
    });
    return payload.pv === (await passwordVersion());
  } catch {
    return false;
  }
}

/** Cookie settings for the session and guest cookies (HTTP-only, so page scripts can't read them). */
export function sessionCookieOptions(maxAge = SESSION_MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

/** Reads one cookie from a request's Cookie header. */
export function readCookie(request: Request, cookieName: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === cookieName) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

/** Reads the session cookie from a request's Cookie header. */
export const readSessionCookie = (request: Request) => readCookie(request, SESSION_COOKIE);

/**
 * True when the request comes from the owner: someone who logged in with APP_PASSWORD.
 * Everyone else is a guest (lib/auth/viewer.ts). With no APP_PASSWORD set, nobody is the owner.
 */
export async function isOwner(request: Request): Promise<boolean> {
  if (!isAuthEnabled()) return false;
  return verifySessionToken(readSessionCookie(request));
}
