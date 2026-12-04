import type { HumanizeSettings, OutputType } from "@/lib/schemas/draft";

/** Undetectable requires at least this many characters (FR-24). */
export const MIN_HUMANIZE_CHARS = 50;

/** `purpose` is not a user setting: it follows the output type (FR-22). */
export const PURPOSE_BY_OUTPUT_TYPE = {
  cover_letter: "Cover Letter",
  email: "Business Material",
} as const satisfies Record<OutputType, string>;
export type HumanizePurpose = (typeof PURPOSE_BY_OUTPUT_TYPE)[OutputType];

/** The `/submit` body (FR-22). Only the letter body is ever sent (FR-21). */
export type SubmitRequest = {
  content: string;
  readability: HumanizeSettings["readability"];
  purpose: HumanizePurpose;
  strength: HumanizeSettings["strength"];
  model: HumanizeSettings["model"];
};

export function buildSubmitRequest(
  body: string,
  outputType: OutputType,
  settings: HumanizeSettings,
): SubmitRequest {
  return {
    content: body,
    readability: settings.readability,
    purpose: PURPOSE_BY_OUTPUT_TYPE[outputType],
    strength: settings.strength,
    model: settings.model,
  };
}

/** Undetectable's output as one paragraph, like Claude's body. Empty means "not done yet". */
export function normalizeHumanizedBody(output: string): string {
  return output.trim().replace(/\s+/g, " ");
}
