import type { ClaudeModel, Effort, OutputType } from "@/lib/schemas/draft";
import { writeLetter, type GeneratedLetter } from "./generate";
import { buildReviseMessage } from "./prompts";

export type ReviseInput = {
  model: ClaudeModel;
  /** How much Claude thinks; the default when left out. */
  effort?: Effort;
  outputType: OutputType;
  /** Null when the resume was deleted after the draft was written. */
  resumeText: string | null;
  jobDescription: string;
  /** The letter as it is now, including manual edits (FR-29). */
  currentSubject: string | null;
  currentText: string;
  portfolioUrl: string;
  feedback: string;
  /** The sample the draft was written with (FR-63). */
  voiceSample?: string;
};

/**
 * A feedback revision (FR-28 – FR-31): Claude rewrites the body (and subject for emails) of the
 * current text, under the same rules and checks as a new draft.
 */
export function reviseLetter(input: ReviseInput, now = Date.now): Promise<GeneratedLetter> {
  return writeLetter(
    {
      model: input.model,
      effort: input.effort,
      outputType: input.outputType,
      sources: {
        resumeText: input.resumeText,
        jobDescription: input.jobDescription,
        other: `${input.currentSubject ?? ""}\n${input.currentText}\n${input.feedback}`,
      },
      buildMessage: (problems) => buildReviseMessage({ ...input, problems }),
    },
    now,
  );
}
