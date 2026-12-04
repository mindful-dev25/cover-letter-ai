import { NextResponse, type NextRequest } from "next/server";
import { isAuthenticated } from "@/lib/auth/session";
import { isAuthEnabled } from "@/lib/config";
import { unauthorized } from "@/lib/http/errors";

/** Paths reachable without a session (FR-2). */
const PUBLIC_PATHS = new Set(["/login", "/api/auth/login"]);

/**
 * Session check before every page and API route (FR-1, FR-2). Route handlers check the
 * session again themselves; this is the first line, not the only one.
 * With no APP_PASSWORD set, login is turned off and every request is let through.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!isAuthEnabled()) {
    return pathname === "/login"
      ? NextResponse.redirect(new URL("/", request.url))
      : NextResponse.next();
  }
  const loggedIn = await isAuthenticated(request);

  if (PUBLIC_PATHS.has(pathname)) {
    // Already logged in: skip the login page.
    if (loggedIn && pathname === "/login") {
      return NextResponse.redirect(new URL("/", request.url));
    }
    return NextResponse.next();
  }

  if (loggedIn) return NextResponse.next();

  if (pathname.startsWith("/api/")) return unauthorized();

  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except Next.js assets and files in public/.
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mjs)$).*)",
  ],
};
