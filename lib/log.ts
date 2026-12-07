/**
 * Server logging that can't leak what users typed (NFR-1, NFR-2). Errors are logged as their
 * name, a shortened message and the stack's code locations, never as whole objects: an SDK
 * error or an error's `cause` can carry request bodies or headers (resume text, job
 * descriptions, API keys).
 */

const MAX_MESSAGE_CHARS = 300;
const MAX_STACK_FRAMES = 8;

/** A one-line-per-frame description of an error that is safe to log. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return `Non-error value thrown (${typeof error}).`;
  const status = (error as { status?: unknown }).status;
  const head = [
    error.name || "Error",
    typeof status === "number" ? ` (HTTP ${status})` : "",
    ": ",
    redact(error.message).slice(0, MAX_MESSAGE_CHARS),
  ].join("");
  const frames = (error.stack ?? "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .slice(0, MAX_STACK_FRAMES)
    .map((line) => line.trimEnd());
  const cause = error.cause instanceof Error ? [`  caused by ${error.cause.name || "Error"}`] : [];
  return [head, ...frames, ...cause].join("\n");
}

/**
 * Removes things that look like secrets or user text from an error message:
 * API keys and bearer tokens, and anything quoted (JSON.parse quotes a slice of its input).
 */
export function redact(message: string): string {
  return message
    .replace(/\b(sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+)/g, "[redacted]")
    .replace(/"[^"]{8,}"/g, '"[…]"');
}

/** Logs an unexpected server error with where it happened, e.g. `POST /api/generate`. */
export function logError(context: string, error: unknown): void {
  console.error(`${context} failed: ${describeError(error)}`);
}
