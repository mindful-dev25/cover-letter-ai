import { jsonError } from "@/lib/http/errors";
import { logError } from "@/lib/log";
import { UndetectableError } from "./errors";

/** Turns an Undetectable failure into the app's `{ error, message }` answer (FR-25). */
export function undetectableErrorResponse(error: unknown): Response {
  if (error instanceof UndetectableError) {
    return jsonError(error.status, `humanize_${error.code}`, error.message);
  }
  logError("Calling Undetectable AI", error);
  return jsonError(502, "humanize_failed", "Something went wrong while humanizing. Try again.");
}

/** Undetectable document ids are passed back to its API, so only plain ids are accepted. */
export const isDocumentId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id);
