import { jwtVerify, SignJWT } from "jose";
import { getSessionSecret } from "./sessionSecret";
import { isOwner, readCookie, sessionCookieOptions } from "./session";

/**
 * Who is using the app:
 * - the **owner** logged in with APP_PASSWORD: their own resumes and drafts, no daily limit;
 * - a **guest** is anyone else. Each guest browser gets its own id in a signed cookie, its own
 *   separate resumes and drafts, and a daily limit on new drafts and revisions.
 */
export type Viewer = { kind: "owner" } | { kind: "guest"; id: string };

export const GUEST_COOKIE = "cla_guest";
/** A guest's space lasts as long as its cookie: a year, renewed on each visit. */
export const GUEST_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

const ALGORITHM = "HS256";
const SUBJECT = "guest";
const secretKey = async () => new TextEncoder().encode(await getSessionSecret());
const GUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A signed token naming one guest, so a guest can't pick another guest's id. */
export async function createGuestToken(id: string = crypto.randomUUID()): Promise<string> {
  return new SignJWT({ gid: id })
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(SUBJECT)
    .setIssuedAt()
    .sign(await secretKey());
}

/** The guest id in a token, or null if the token isn't one of ours. */
export async function verifyGuestToken(token: string | undefined | null): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, await secretKey(), {
      algorithms: [ALGORITHM],
      subject: SUBJECT,
    });
    return typeof payload.gid === "string" && GUEST_ID.test(payload.gid) ? payload.gid : null;
  } catch {
    return null;
  }
}

export const readGuestId = (request: Request) =>
  verifyGuestToken(readCookie(request, GUEST_COOKIE));

export const guestCookieOptions = () => sessionCookieOptions(GUEST_MAX_AGE_SECONDS);

/**
 * The owner if logged in, otherwise the guest named by the guest cookie. Null only when a
 * guest has no valid cookie yet; the proxy gives every browser one before its first request.
 */
export async function getViewer(request: Request): Promise<Viewer | null> {
  if (await isOwner(request)) return { kind: "owner" };
  const id = await readGuestId(request);
  return id ? { kind: "guest", id } : null;
}
