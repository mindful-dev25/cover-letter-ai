import { logError } from "@/lib/log";
import { UndetectableError } from "./errors";

/** `[your notice period]`-style gaps Claude leaves for the applicant to fill in (FR-53). */
const PLACEHOLDER = /\[[^\]\n]{1,80}\]/g;

/**
 * The placeholders of Claude's answer that a rewrite dropped or reworded. Losing one would hide
 * a gap the applicant must fill in, so such a text is never used (FR-57).
 */
export const lostPlaceholders = (claudeAnswer: string, rewritten: string): string[] =>
  (claudeAnswer.match(PLACEHOLDER) ?? []).filter((p) => !rewritten.includes(p));

/** The message of the first failure, readable for the applicant. */
export function firstFailureMessage(errors: unknown[]): string | null {
  const error = errors[0];
  if (error === undefined) return null;
  if (error instanceof UndetectableError) return error.message;
  logError("Humanizing answers", error);
  return "Something went wrong while humanizing. Try again.";
}
