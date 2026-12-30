import type { z } from "zod";
import type { ClaudeModel } from "@/lib/schemas/draft";
import { getClaudeClient } from "./client";
import { ClaudeError, toClaudeError } from "./errors";

export type Effort = "low" | "medium" | "high";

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

/** A Claude request with structured output (CL-4), checked by the app after it arrives. */
export type CheckedRequest<T> = {
  model: ClaudeModel;
  system: string;
  /** JSON schema for `output_config.format`. */
  jsonSchema: Record<string, unknown>;
  /** Reads the parsed JSON. */
  schema: z.ZodType<T>;
  maxTokens?: number;
  /** How much Claude thinks, when other than usual. */
  effort?: Effort;
  /** Time for both attempts together, when less than usual. */
  totalBudgetMs?: number;
  /** The user message; `problems` lists what was wrong with a first attempt. */
  buildMessage: (problems?: string[]) => string;
  /** What breaks the app's rules; empty when the output is usable. */
  findProblems: (output: T) => string[];
  /** What is worth a second attempt, but not worth failing for if that doesn't fix it. */
  findFlaws?: (output: T) => string[];
  /**
   * Return a second answer that still has problems instead of failing, for callers that can use
   * the rest of it. They check it themselves.
   */
  returnWithProblems?: boolean;
  /** What Claude writes, for error messages: "draft", "answers". */
  what: string;
};

/** One Claude request. Returns the parsed JSON, or throws a ClaudeError. */
async function requestJson<T>(
  input: CheckedRequest<T>,
  problems: string[] | undefined,
  timeoutMs: number,
): Promise<T> {
  const client = getClaudeClient();
  const response = await client.beta.messages.create(
    {
      model: input.model,
      max_tokens: input.maxTokens ?? CLAUDE_SETTINGS.maxTokens,
      system: input.system,
      messages: [{ role: "user", content: input.buildMessage(problems) }],
      output_config: {
        effort: input.effort ?? CLAUDE_SETTINGS.effort,
        format: { type: "json_schema", schema: input.jsonSchema },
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
  const parsed = input.schema.safeParse(json);
  if (!parsed.success) {
    throw new ClaudeError("invalid_output", "Claude's answer was missing fields. Try again.");
  }
  return parsed.data;
}

/**
 * Asks Claude and checks the answer against the app's rules. If it breaks them, asks once more
 * with the problems listed, when there's time for it. Throws a ClaudeError.
 */
export async function requestChecked<T>(input: CheckedRequest<T>, now = Date.now): Promise<T> {
  const deadline = now() + (input.totalBudgetMs ?? CLAUDE_SETTINGS.totalBudgetMs);
  try {
    const first = await requestJson(input, undefined, deadline - now());
    let problems = input.findProblems(first);
    const flaws = input.findFlaws?.(first) ?? [];
    const usable = problems.length === 0;
    if (usable && flaws.length === 0) return first;

    let output = first;
    if (deadline - now() >= CLAUDE_SETTINGS.minRetryBudgetMs) {
      try {
        output = await requestJson(input, [...problems, ...flaws], deadline - now());
      } catch (error) {
        if (usable) return first;
        throw error;
      }
      problems = input.findProblems(output);
      // A second attempt that is worse than a usable first one isn't used.
      if (problems.length > 0 && usable) return first;
    }
    if (problems.length > 0 && !input.returnWithProblems) {
      throw new ClaudeError(
        "invalid_output",
        `Claude's ${input.what} didn't follow the format (${problems[0]}). Try again.`,
      );
    }
    return output;
  } catch (error) {
    throw toClaudeError(error);
  }
}
