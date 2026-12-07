import { cookies } from "next/headers";
import { connection } from "next/server";
import type { z } from "zod";
import { GUEST_COOKIE, guestCookieOptions, newGuestId } from "@/lib/auth/guestCookie";
import { getViewer, type Viewer } from "@/lib/auth/viewer";
import { isAuthEnabled } from "@/lib/config";
import { fieldErrors } from "@/lib/schemas/fieldErrors";
import { jsonError } from "./errors";

type ViewerCheck = { ok: true; viewer: Viewer } | { ok: false; response: Response };

/**
 * Works out who is asking: the owner or a guest (lib/auth/viewer.ts). Route handlers do this
 * themselves; the proxy is not the only guard. Also marks the handler as per-request, so a GET
 * handler is never prerendered at build time.
 *
 * A request with no usable guest cookie starts a new guest here, and the answer sets the cookie.
 * The proxy normally hands one over first, but that can't be relied on everywhere (on Netlify
 * the proxy runs as an Edge Function, and a cookie from an older version may be left over).
 */
export async function requireViewer(request: Request): Promise<ViewerCheck> {
  await connection();
  const viewer = await getViewer(request);
  if (viewer) return { ok: true, viewer };
  const id = newGuestId();
  (await cookies()).set(GUEST_COOKIE, id, guestCookieOptions());
  return { ok: true, viewer: { kind: "guest", id } };
}

/**
 * Like requireViewer, but only the owner (logged in with APP_PASSWORD) may continue. With no
 * APP_PASSWORD nobody can log in, so these routes stay open to everyone, as they were before.
 */
export async function requireOwner(request: Request): Promise<ViewerCheck> {
  const check = await requireViewer(request);
  if (check.ok && check.viewer.kind !== "owner" && isAuthEnabled()) {
    return {
      ok: false,
      response: jsonError(403, "owner_only", "Log in with the password to see this."),
    };
  }
  return check;
}

export const MAX_JSON_BODY_BYTES = 256 * 1024;

type Parsed<T> = { ok: true; data: T } | { ok: false; response: Response };

/** Reads a JSON body (size-capped) and validates it with a Zod schema. */
export async function parseJsonBody<T>(request: Request, schema: z.ZodType<T>): Promise<Parsed<T>> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_JSON_BODY_BYTES) {
    return { ok: false, response: jsonError(413, "too_large", "The request is too large.") };
  }
  const text = await request.text();
  if (text.length > MAX_JSON_BODY_BYTES) {
    return { ok: false, response: jsonError(413, "too_large", "The request is too large.") };
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return {
      ok: false,
      response: jsonError(400, "invalid_json", "The request is not valid JSON."),
    };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error);
    const first = Object.values(errors)[0] ?? "Some fields are not valid.";
    return {
      ok: false,
      response: jsonError(400, "invalid_request", first, { fieldErrors: errors }),
    };
  }
  return { ok: true, data: parsed.data };
}

/** Resume ids are UUIDs; anything else can't exist, so answer 404 without touching storage. */
export const isUuid = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
