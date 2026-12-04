import type { ClaudeModel, OutputType } from "@/lib/schemas/draft";
import { getClaudeClient } from "./client";
import { ClaudeError, toClaudeError } from "./errors";
import {
  ClaudeLetterSchema,
  findOutputProblems,
  LETTER_OUTPUT_JSON_SCHEMA,
  normalizeOutput,
  type ClaudeLetter,
} from "./output";
import { buildGenerateMessage, buildSystemPrompt } from "./prompts";

/** Settings kept in code (CL-3). Low effort keeps each call well inside the function limit. */
export const CLAUDE_SETTINGS = {
  effort: "low",
  // Room for adaptive thinking plus a short JSON answer.
  maxTokens: 4000,
  // Netlify functions stop after 60 s; leave time for storage and the response.
  totalBudgetMs: 50_000,
  // A second, corrected attempt is only worth starting with this much time left.
  minRetryBudgetMs: 15_000,
} as const;

/** Opus 5.5 and Sonnet 5.5 have a server-side refusal fallback; Haiku 5.5 has none (CL-6). */
const FALLBACK_MODELS: ReadonlySet<string> = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export type GenerateInput = {
  model: ClaudeModel;
  outputType: OutputType;
  resumeText: string;
  jobDescription: string;
};

export type GeneratedLetter = ReturnType<typeof normalizeOutput>;

/** What every letter request needs: the model, the output type and the user message. */
export type LetterRequest = {
  model: ClaudeModel;
  outputType: OutputType;
  /** The user message; `problems` lists what was wrong with a first attempt. */
  buildMessage: (problems?: string[]) => string;
};

/** One Claude request. Returns the parsed JSON, or throws a ClaudeError. */
async function requestLetter(
  input: LetterRequest,
  problems: string[] | undefined,
  timeoutMs: number,
): Promise<ClaudeLetter> {
  const client = getClaudeClient();
  const response = await client.beta.messages.create(
    {
      model: input.model,
      max_tokens: CLAUDE_SETTINGS.maxTokens,
      system: buildSystemPrompt(input.outputType),
      messages: [{ role: "user", content: input.buildMessage(problems) }],
      output_config: {
        effort: CLAUDE_SETTINGS.effort,
        format: { type: "json_schema", schema: LETTER_OUTPUT_JSON_SCHEMA },
      },
      ...(FALLBACK_MODELS.has(input.model)
        ? { betas: [FALLBACK_BETA], fallbacks: "default" as const }
        : {}),
    },
    { timeout: timeoutMs },
  );

  // Check why it stopped before reading the content (CL-6).
  if (response.stop_reason === "refusal") {
    throw new ClaudeError(
      "refusal",
      "Claude declined to write this one. Try again, or edit the job description.",
    );
  }
  if (response.stop_reason === "max_tokens") {
    throw new ClaudeError("max_tokens", "Claude's answer was cut off. Try again.");
  }

  const text = response.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ClaudeError("invalid_output", "Claude's answer could not be read. Try again.");
  }
  const parsed = ClaudeLetterSchema.safeParse(json);
  if (!parsed.success) {
    throw new ClaudeError("invalid_output", "Claude's answer was missing fields. Try again.");
  }
  return parsed.data;
}

/**
 * Asks Claude for a body (and subject for emails) and checks it against the format rules
 * (FR-15 – FR-20). If the answer breaks them, asks once more with the problems listed.
 */
export async function writeLetter(input: LetterRequest, now = Date.now): Promise<GeneratedLetter> {
  const deadline = now() + CLAUDE_SETTINGS.totalBudgetMs;
  try {
    let output = await requestLetter(input, undefined, deadline - now());
    let problems = findOutputProblems(output, input.outputType);
    if (problems.length > 0 && deadline - now() >= CLAUDE_SETTINGS.minRetryBudgetMs) {
      output = await requestLetter(input, problems, deadline - now());
      problems = findOutputProblems(output, input.outputType);
    }
    if (problems.length > 0) {
      throw new ClaudeError(
        "invalid_output",
        `Claude's draft didn't follow the format (${problems[0]}). Try again.`,
      );
    }
    return normalizeOutput(output, input.outputType);
  } catch (error) {
    throw toClaudeError(error);
  }
}

/** A new draft: body, subject, and company, role and contact from the job description. */
export function generateLetter(input: GenerateInput, now = Date.now): Promise<GeneratedLetter> {
  return writeLetter(
    {
      model: input.model,
      outputType: input.outputType,
      buildMessage: (problems) => buildGenerateMessage({ ...input, problems }),
    },
    now,
  );
}
