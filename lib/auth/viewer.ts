import { GUEST_COOKIE, isGuestId } from "./guestCookie";
import { isOwner, readCookie } from "./session";

export { GUEST_COOKIE } from "./guestCookie";

/**
 * Who is using the app:
 * - the **owner** logged in with APP_PASSWORD: their own resumes and drafts, no daily limit;
 * - a **guest** is anyone else. Each guest browser gets its own id in a cookie (set by the
 *   proxy), its own separate resumes and drafts, and a daily limit on new drafts and revisions.
 */
export type Viewer = { kind: "owner" } | { kind: "guest"; id: string };

/** The guest id in the request's guest cookie, or null if there is none or it's malformed. */
export function readGuestId(request: Request): string | null {
  const value = readCookie(request, GUEST_COOKIE);
  return isGuestId(value) ? value : null;
}

/**
 * The owner if logged in, otherwise the guest named by the guest cookie. Null only when a
 * guest has no valid cookie yet; the proxy gives every browser one before its first request.
 */
export async function getViewer(request: Request): Promise<Viewer | null> {
  if (await isOwner(request)) return { kind: "owner" };
  const id = readGuestId(request);
  return id ? { kind: "guest", id } : null;
}
