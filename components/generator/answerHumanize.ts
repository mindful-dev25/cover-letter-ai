import type { ApiResult } from "@/lib/http/client";
import type { Draft, HumanizeAnswersStarted, HumanizeAnswersStatus } from "@/lib/schemas/draft";
import { HUMANIZE_POLL_MS, HUMANIZE_TIMEOUT_MS } from "./humanizePoll";

type Job = HumanizeAnswersStarted["jobs"][number];

export type AnswerHumanizeOutcome =
  | {
      type: "done";
      /** Humanized and saved. */
      humanized: string[];
      /** Claude's answer kept: humanizing lost a [placeholder]. */
      kept: string[];
      /** Under Undetectable's minimum length, so not sent. */
      tooShort: string[];
      /** Not finished in time, or refused by Undetectable (see `message`). */
      failed: string[];
      message: string | null;
    }
  | { type: "failed"; message: string }
  | { type: "cancelled" };

type Steps = {
  start: () => Promise<ApiResult<HumanizeAnswersStarted>>;
  check: (jobs: Job[]) => Promise<ApiResult<HumanizeAnswersStatus>>;
  /** Called after every check with the saved draft, so finished answers show at once. */
  onProgress: (draft: Draft, finished: string[]) => void;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
  signal: AbortSignal;
  pollMs?: number;
  timeoutMs?: number;
};

export const ANSWERS_TIMEOUT_MESSAGE =
  "Undetectable AI didn't finish within 90 seconds, so Claude's answer is shown. Try Humanize again.";

/**
 * Humanizes a batch of answers (FR-57): sends them all, then checks the unfinished ones every
 * 5 s for up to 90 s, like the letter (FR-23). Each check saves whatever has finished.
 */
export async function humanizeAnswers({
  start,
  check,
  onProgress,
  sleep,
  now,
  signal,
  pollMs = HUMANIZE_POLL_MS,
  timeoutMs = HUMANIZE_TIMEOUT_MS,
}: Steps): Promise<AnswerHumanizeOutcome> {
  const startedAt = now();
  const started = await start();
  if (signal.aborted) return { type: "cancelled" };
  if (!started.ok) return { type: "failed", message: started.message };

  const { tooShort } = started.data;
  const failed = [...started.data.failed];
  let message = started.data.message;
  const humanized: string[] = [];
  const kept: string[] = [];
  let jobs = started.data.jobs;

  while (jobs.length > 0) {
    await sleep(pollMs, signal);
    if (signal.aborted) return { type: "cancelled" };
    const result = await check(jobs);
    if (signal.aborted) return { type: "cancelled" };
    if (!result.ok) {
      failed.push(...jobs.map((j) => j.questionId));
      message ??= result.message;
      break;
    }
    const { pending, draft } = result.data;
    const settled = jobs.filter((j) => !pending.includes(j.questionId)).map((j) => j.questionId);
    for (const id of settled) {
      if (result.data.kept.includes(id)) kept.push(id);
      else if (result.data.failed.includes(id)) failed.push(id);
      else humanized.push(id);
    }
    message ??= result.data.message;
    onProgress(draft, settled);
    // A document that failed to check is given up on; the rest keep going.
    jobs = jobs.filter((j) => pending.includes(j.questionId));
    if (jobs.length > 0 && now() - startedAt >= timeoutMs) {
      failed.push(...jobs.map((j) => j.questionId));
      message ??= ANSWERS_TIMEOUT_MESSAGE;
      break;
    }
  }
  return { type: "done", humanized, kept, tooShort, failed, message };
}
