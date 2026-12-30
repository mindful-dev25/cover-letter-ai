import Anthropic from "@anthropic-ai/sdk";
import { logError, redact } from "@/lib/log";

export type ClaudeErrorCode =
  | "not_configured"
  | "auth"
  | "rate_limited"
  | "unavailable"
  | "timeout"
  | "connection"
  | "bad_request"
  | "refusal"
  | "max_tokens"
  | "schema_failed"
  | "invalid_output";

/** HTTP status the API routes answer with. 503 (not 429) for Claude's rate limit, so the
 *  browser never confuses it with the app's own daily limit. */
const STATUS: Record<ClaudeErrorCode, number> = {
  not_configured: 500,
  auth: 502,
  rate_limited: 503,
  unavailable: 503,
  timeout: 504,
  connection: 502,
  bad_request: 502,
  refusal: 422,
  max_tokens: 502,
  schema_failed: 502,
  invalid_output: 502,
};

export class ClaudeError extends Error {
  readonly status: number;
  constructor(
    readonly code: ClaudeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ClaudeError";
    this.status = STATUS[code];
  }
}

/** Maps SDK errors to messages the user can act on (CL-7). Never includes the key. */
export function toClaudeError(error: unknown): ClaudeError {
  if (error instanceof ClaudeError) return error;
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return new ClaudeError("auth", "Claude rejected the API key. Check ANTHROPIC_API_KEY.");
  }
  // The only thing a request names that Claude may not have is the model.
  if (error instanceof Anthropic.NotFoundError) {
    return new ClaudeError("bad_request", "Claude doesn't have this model. Pick another one.");
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new ClaudeError(
      "rate_limited",
      "Claude is getting too many requests. Try again shortly.",
    );
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new ClaudeError("timeout", "Claude took too long to answer. Try again.");
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new ClaudeError("connection", "Could not reach Claude. Try again in a moment.");
  }
  if (error instanceof Anthropic.APIError) {
    if (error.status === undefined || error.status >= 500) {
      return new ClaudeError(
        "unavailable",
        "Claude is having problems right now. Try again shortly.",
      );
    }
    console.error(`Claude API error ${error.status}: ${redact(error.message).slice(0, 300)}`);
    return new ClaudeError(
      "bad_request",
      `Claude could not handle the request (HTTP ${error.status}).`,
    );
  }
  logError("Calling Claude", error);
  return new ClaudeError("unavailable", "Something went wrong while calling Claude. Try again.");
}
