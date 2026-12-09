import { logError } from "@/lib/log";
import { UndetectableError } from "./errors";

/** `[your notice period]`-style gaps Claude leaves for the applicant to fill in (FR-53). */
const PLACEHOLDER = /\[[^\]\n]{1,80}\]/g;

/**
 * Whether a humanized answer still has every placeholder of Claude's answer, word for word. A
 * rewrite that drops or rewords one would hide a gap the applicant must fill in, so Claude's
 * answer is kept instead (FR-57).
 */
export function keepsPlaceholders(claudeAnswer: string, humanized: string): boolean {
  return (claudeAnswer.match(PLACEHOLDER) ?? []).every((p) => humanized.includes(p));
}

/** The message of the first failure, readable for the applicant. */
export function firstFailureMessage(errors: unknown[]): string | null {
  const error = errors[0];
  if (error === undefined) return null;
  if (error instanceof UndetectableError) return error.message;
  logError("Humanizing answers", error);
  return "Something went wrong while humanizing. Try again.";
}
