import { connection } from "next/server";
import type { z } from "zod";
import { isAuthenticated } from "@/lib/auth/session";
import { fieldErrors } from "@/lib/schemas/fieldErrors";
import { jsonError, unauthorized } from "./errors";

/**
 * Route handlers check the session themselves too; the proxy is not the only guard.
 * Also marks the handler as per-request: with login off and the memory store, a GET handler
 * would otherwise never touch the request and could be prerendered at build time.
 */
export async function requireAuth(request: Request): Promise<Response | null> {
  await connection();
  return (await isAuthenticated(request)) ? null : unauthorized();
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
