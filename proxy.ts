import { NextResponse, type NextRequest } from "next/server";
import { GUEST_COOKIE, guestCookieOptions, isGuestId, newGuestId } from "@/lib/auth/guestCookie";

/**
 * Runs before every page and API route. Logging in is optional (FR-1 – FR-4), so nobody is
 * turned away here: the proxy only makes sure every browser has a guest cookie before its first
 * request reaches the app, so all its requests share one separate space for its data.
 *
 * Netlify runs this as an Edge Function, which can't use the app's storage or files. So it
 * never checks the login or reads secrets; route handlers work out who is asking
 * (lib/auth/viewer.ts), and the login page sends a logged-in owner on to the app.
 */
export function proxy(request: NextRequest) {
  const current = request.cookies.get(GUEST_COOKIE)?.value;
  if (isGuestId(current)) {
    const response = NextResponse.next();
    // Renew the cookie on page visits, so an active guest keeps their space.
    if (!request.nextUrl.pathname.startsWith("/api/")) {
      response.cookies.set(GUEST_COOKIE, current, guestCookieOptions());
    }
    return response;
  }

  // First visit (or a broken cookie): hand the new cookie to this request too, so the page or
  // route already sees it.
  const id = newGuestId();
  const headers = new Headers(request.headers);
  const others = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c && !c.startsWith(`${GUEST_COOKIE}=`));
  headers.set("cookie", [...others, `${GUEST_COOKIE}=${id}`].join("; "));
  const response = NextResponse.next({ request: { headers } });
  response.cookies.set(GUEST_COOKIE, id, guestCookieOptions());
  return response;
}

export const config = {
  // Everything except Next.js assets and files in public/.
  matcher: [
    "/((?!_next/static|_next/image|favicon\.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico|mjs)$).*)",
  ],
};
