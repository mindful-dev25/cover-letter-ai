import { NextResponse, type NextRequest } from "next/server";
import { isOwner } from "@/lib/auth/session";
import { createGuestToken, GUEST_COOKIE, guestCookieOptions, readGuestId } from "@/lib/auth/viewer";
import { isAuthEnabled } from "@/lib/config";

/**
 * Runs before every page and API route. Logging in is optional (FR-1 – FR-4):
 * - the owner (logged in with APP_PASSWORD) passes straight through;
 * - everyone else is a guest. A browser without a guest cookie gets one here, before its first
 *   request reaches the app, so all its requests share one separate space for its data.
 * Route handlers work out who is asking again themselves (lib/auth/viewer.ts).
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const owner = await isOwner(request);

  // The login page is only useful to a guest when a password is set.
  if (pathname === "/login" && (owner || !isAuthEnabled())) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  if (owner) return NextResponse.next();

  const guestId = await readGuestId(request);
  const token = guestId ? null : await createGuestToken();
  if (!token) {
    // Renew the cookie on page visits, so an active guest keeps their space.
    const response = NextResponse.next();
    if (!pathname.startsWith("/api/")) {
      response.cookies.set(GUEST_COOKIE, request.cookies.get(GUEST_COOKIE)!.value, {
        ...guestCookieOptions(),
      });
    }
    return response;
  }

  // First visit: hand the new cookie to this request too, so the page or route sees it.
  const headers = new Headers(request.headers);
  const others = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c && !c.startsWith(`${GUEST_COOKIE}=`));
  headers.set("cookie", [...others, `${GUEST_COOKIE}=${token}`].join("; "));
  const response = NextResponse.next({ request: { headers } });
  response.cookies.set(GUEST_COOKIE, token, guestCookieOptions());
  return response;
}

export const config = {
  // Everything except Next.js assets and files in public/.
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mjs)$).*)",
  ],
};
