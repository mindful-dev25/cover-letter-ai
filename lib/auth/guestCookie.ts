/**
 * The guest cookie, kept free of storage, secrets and Node APIs: `proxy.ts` imports it, and
 * Netlify runs the proxy as an Edge Function, which can't read files or the app's storage.
 *
 * The value is a random UUID (122 random bits). It works like a session id: it can't be guessed,
 * so a guest can only ever name their own space. It gives no rights beyond that space; the
 * owner is recognised only by the signed session cookie (lib/auth/session.ts).
 */
export const GUEST_COOKIE = "cla_guest";
/** A guest's space lasts as long as its cookie: a year, renewed on each page visit. */
export const GUEST_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

const GUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const isGuestId = (value: string | undefined | null): value is string =>
  typeof value === "string" && GUEST_ID.test(value);

export const newGuestId = () => crypto.randomUUID();

export function guestCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: GUEST_MAX_AGE_SECONDS,
  };
}
