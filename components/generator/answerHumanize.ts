import type { ApiResult } from "@/lib/http/client";
import type {
  Draft,
  HumanizeAnswersReviewed,
  HumanizeAnswersStarted,
  HumanizeAnswersStatus,
} from "@/lib/schemas/draft";
import { HUMANIZE_POLL_MS, HUMANIZE_TIMEOUT_MS } from "./humanizePoll";

/** A question and the Undetectable document of its answer. */
export type AnswerJob = HumanizeAnswersStarted["jobs"][number];

export type AnswerHumanizeOutcome =
  | {
      type: "done";
      /** Humanized, reviewed and saved. */
      humanized: string[];
      /** Claude's answer kept: the humanized one was still wrong after the review. */
      kept: HumanizeAnswersReviewed["kept"];
      /** Under Undetectable's minimum length, so not sent. */
      tooShort: string[];
      /** Not finished in time, refused by Undetectable, or not reviewed (see `message`). */
      failed: string[];
      /** Finished documents whose review failed: repeat that, don't humanize again. */
      toReview: AnswerJob[];
      message: string | null;
    }
  | { type: "failed"; message: string }
  | { type: "cancelled" };

type Steps = {
  /** Sends answers to Undetectable; null when there are only documents left `toReview`. */
  start: (() => Promise<ApiResult<HumanizeAnswersStarted>>) | null;
  /** Documents an earlier run finished without a review. */
  toReview?: AnswerJob[];
  check: (jobs: AnswerJob[]) => Promise<ApiResult<HumanizeAnswersStatus>>;
  review: (jobs: AnswerJob[]) => Promise<ApiResult<HumanizeAnswersReviewed>>;
  /** Called when these answers' review starts. */
  onReview: (ids: string[]) => void;
  /** Called after every review with the saved draft, so finished answers show at once. */
  onProgress: (draft: Draft, finished: string[]) => void;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
  signal: AbortSignal;
  pollMs?: number;
  timeoutMs?: number;
};

export const ANSWERS_TIMEOUT_MESSAGE =
  "Undetectable AI didn't finish within 90 seconds, so Claude's answer is shown. Try Humanize again.";

const idsOf = (jobs: readonly AnswerJob[]) => jobs.map((j) => j.questionId);

/**
 * Humanizes a batch of answers (FR-57): sends them all, checks the unfinished ones every 5 s for
 * up to 90 s, like the letter (FR-23), and has whatever has finished reviewed and saved (FR-59).
 * Reviews run one after another, since each saves the draft.
 */
export async function humanizeAnswers({
  start,
  toReview: waiting = [],
  check,
  review,
  onReview,
  onProgress,
  sleep,
  now,
  signal,
  pollMs = HUMANIZE_POLL_MS,
  timeoutMs = HUMANIZE_TIMEOUT_MS,
}: Steps): Promise<AnswerHumanizeOutcome> {
  const startedAt = now();
  let jobs: AnswerJob[] = [];
  let tooShort: string[] = [];
  const failed: string[] = [];
  let message: string | null = null;
  if (start) {
    const started = await start();
    if (signal.aborted) return { type: "cancelled" };
    if (started.ok) {
      ({ jobs, tooShort, message } = started.data);
      failed.push(...started.data.failed);
    } else if (waiting.length === 0) return { type: "failed", message: started.message };
    else message = started.message;
  }

  const humanized: string[] = [];
  const kept: HumanizeAnswersReviewed["kept"] = [];
  const toReview: AnswerJob[] = [];
  const reviewNow = async (ready: AnswerJob[]) => {
    const ids = idsOf(ready);
    onReview(ids);
    const result = await review(ready);
    if (signal.aborted) return;
    const notReviewed = result.ok ? result.data.failed : ids;
    toReview.push(...ready.filter((j) => notReviewed.includes(j.questionId)));
    failed.push(...notReviewed);
    message ??= result.ok ? result.data.message : result.message;
    if (!result.ok) return;
    kept.push(...result.data.kept);
    const unchanged = [...notReviewed, ...result.data.kept.map((k) => k.questionId)];
    humanized.push(...ids.filter((id) => !unchanged.includes(id)));
    onProgress(result.data.draft, ids);
  };

  if (waiting.length > 0) {
    await reviewNow(waiting);
    if (signal.aborted) return { type: "cancelled" };
  }
  while (jobs.length > 0) {
    await sleep(pollMs, signal);
    if (signal.aborted) return { type: "cancelled" };
    const result = await check(jobs);
    if (signal.aborted) return { type: "cancelled" };
    if (!result.ok) {
      failed.push(...idsOf(jobs));
      message ??= result.message;
      break;
    }
    const { ready, pending } = result.data;
    // A document that failed to check is given up on; the rest keep going.
    failed.push(...result.data.failed);
    message ??= result.data.message;
    const finished = jobs.filter((j) => ready.includes(j.questionId));
    jobs = jobs.filter((j) => pending.includes(j.questionId));
    const late = jobs.length > 0 && now() - startedAt >= timeoutMs;
    if (finished.length > 0) {
      await reviewNow(finished);
      if (signal.aborted) return { type: "cancelled" };
    }
    if (late) {
      failed.push(...idsOf(jobs));
      message ??= ANSWERS_TIMEOUT_MESSAGE;
      break;
    }
  }
  return { type: "done", humanized, kept, tooShort, failed, toReview, message };
}
