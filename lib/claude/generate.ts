import type { ClaudeModel, OutputType } from "@/lib/schemas/draft";
import {
  ClaudeLetterSchema,
  findOutputFlaws,
  findOutputProblems,
  LETTER_OUTPUT_JSON_SCHEMA,
  normalizeOutput,
  type LetterSources,
} from "./output";
import { buildGenerateMessage, buildSystemPrompt } from "./prompts";
import { requestChecked, type Effort } from "./structured";

export { CLAUDE_SETTINGS, FALLBACK_BETA } from "./structured";

export type GenerateInput = {
  model: ClaudeModel;
  outputType: OutputType;
  resumeText: string;
  jobDescription: string;
  /** Something the applicant wrote, to match their style (FR-63). */
  voiceSample?: string;
  /** How much Claude thinks, when other than usual; used to compare settings. */
  effort?: Effort;
};

export type GeneratedLetter = ReturnType<typeof normalizeOutput>;

/** What every letter request needs: the model, the output type and the user message. */
export type LetterRequest = {
  model: ClaudeModel;
  outputType: OutputType;
  effort?: Effort;
  sources: LetterSources;
  /** The user message; `problems` lists what was wrong with a first attempt. */
  buildMessage: (problems?: string[]) => string;
};

/**
 * Asks Claude for a body (and subject for emails) and checks it against the format rules
 * (FR-15 – FR-20). If the answer breaks them, asks once more with the problems listed.
 */
export async function writeLetter(input: LetterRequest, now = Date.now): Promise<GeneratedLetter> {
  const output = await requestChecked(
    {
      model: input.model,
      effort: input.effort,
      system: buildSystemPrompt(input.outputType),
      jsonSchema: LETTER_OUTPUT_JSON_SCHEMA,
      schema: ClaudeLetterSchema,
      buildMessage: input.buildMessage,
      findProblems: (letter) => findOutputProblems(letter, input.outputType),
      findFlaws: (letter) => findOutputFlaws(letter, input.sources),
      what: "draft",
    },
    now,
  );
  return normalizeOutput(output, input.outputType, input.sources.jobDescription);
}

/** A new draft: body, subject, and company, role, contact and questions from the job description. */
export function generateLetter(input: GenerateInput, now = Date.now): Promise<GeneratedLetter> {
  return writeLetter(
    {
      model: input.model,
      outputType: input.outputType,
      effort: input.effort,
      sources: { resumeText: input.resumeText, jobDescription: input.jobDescription },
      buildMessage: (problems) => buildGenerateMessage({ ...input, problems }),
    },
    now,
  );
}
