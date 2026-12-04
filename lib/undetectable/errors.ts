export type UndetectableErrorCode =
  | "not_configured"
  | "auth"
  | "no_credits"
  | "rate_limited"
  | "unavailable"
  | "timeout"
  | "connection"
  | "bad_request"
  | "invalid_response";

/** HTTP status the API routes answer with. 503 (not 429) for Undetectable's rate limit, so the
 *  browser never confuses it with the app's own daily limit. */
const STATUS: Record<UndetectableErrorCode, number> = {
  not_configured: 500,
  auth: 502,
  no_credits: 402,
  rate_limited: 503,
  unavailable: 503,
  timeout: 504,
  connection: 502,
  bad_request: 502,
  invalid_response: 502,
};

const MESSAGES: Record<UndetectableErrorCode, string> = {
  not_configured: "Humanizing is not set up: UNDETECTABLE_API_KEY is missing.",
  auth: "Undetectable AI rejected the API key. Check UNDETECTABLE_API_KEY.",
  no_credits: "Your Undetectable AI account is out of credits. Top it up, then retry.",
  rate_limited: "Undetectable AI is getting too many requests. Try again shortly.",
  unavailable: "Undetectable AI is having problems right now. Try again shortly.",
  timeout: "Undetectable AI took too long to answer. Try again.",
  connection: "Could not reach Undetectable AI. Try again in a moment.",
  bad_request: "Undetectable AI could not handle the request.",
  invalid_response: "Undetectable AI sent an answer the app doesn't understand.",
};

export class UndetectableError extends Error {
  readonly status: number;
  constructor(
    readonly code: UndetectableErrorCode,
    message: string = MESSAGES[code],
  ) {
    super(message);
    this.name = "UndetectableError";
    this.status = STATUS[code];
  }
}

const INSUFFICIENT_CREDITS = /insufficient credits|out of (words|credits)/i;

/**
 * Maps an HTTP error answer to a typed error (FR-25). Undetectable documents 402 for "out of
 * words", but its submit example shows a 400 with "Insufficient credits", so both count.
 */
export function errorFromResponse(status: number, bodyText: string): UndetectableError {
  if (status === 402 || INSUFFICIENT_CREDITS.test(bodyText)) {
    return new UndetectableError("no_credits");
  }
  if (status === 401 || status === 403) return new UndetectableError("auth");
  if (status === 429) return new UndetectableError("rate_limited");
  if (status >= 500) return new UndetectableError("unavailable");
  return new UndetectableError(
    "bad_request",
    `Undetectable AI could not handle the request (HTTP ${status}).`,
  );
}
