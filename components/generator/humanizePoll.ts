import type { ApiResult } from "@/lib/http/client";
import type { Draft, HumanizeReviewed, HumanizeStatus } from "@/lib/schemas/draft";

/** Poll every 5 s and give up after 90 s (FR-23). */
export const HUMANIZE_POLL_MS = 5_000;
export const HUMANIZE_TIMEOUT_MS = 90_000;

export type HumanizeOutcome =
  | { type: "done"; draft: Draft }
  /** `reviewDocId` is set when only the review failed: repeat it, don't humanize again. */
  | { type: "failed"; message: string; reviewDocId: string | null }
  | { type: "skipped"; message: string }
  | { type: "cancelled" };

type Steps = {
  submit: () => Promise<ApiResult<{ docId: string }>>;
  check: (docId: string) => Promise<ApiResult<HumanizeStatus>>;
  review: (docId: string) => Promise<ApiResult<HumanizeReviewed>>;
  /** Called when Undetectable has finished and the review starts. */
  onReview: () => void;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
  signal: AbortSignal;
  /** A finished document whose review failed: go straight to the review. */
  reviewDocId?: string | null;
  pollMs?: number;
  timeoutMs?: number;
};

export const TIMEOUT_MESSAGE =
  "Undetectable AI didn't finish within 90 seconds. The Claude draft is shown; you can retry.";

/** Another review of the same text won't help: it was judged unusable, or Claude declined it. */
const NEEDS_NEW_TEXT = new Set(["review_rejected", "review_refusal", "not_found"]);

/**
 * Submits a body for humanizing, polls until Undetectable is done, fails, or the time is up, and
 * then has the text reviewed (FR-59). The last check happens at or after the deadline, so a
 * document finishing just in time counts.
 */
export async function runHumanize({
  submit,
  check,
  review,
  onReview,
  sleep,
  now,
  signal,
  reviewDocId = null,
  pollMs = HUMANIZE_POLL_MS,
  timeoutMs = HUMANIZE_TIMEOUT_MS,
}: Steps): Promise<HumanizeOutcome> {
  const failed = (message: string): HumanizeOutcome => ({
    type: "failed",
    message,
    reviewDocId: null,
  });
  let docId = reviewDocId;
  if (!docId) {
    const startedAt = now();
    const submitted = await submit();
    if (signal.aborted) return { type: "cancelled" };
    if (!submitted.ok) {
      return submitted.error === "too_short"
        ? { type: "skipped", message: submitted.message }
        : failed(submitted.message);
    }
    docId = submitted.data.docId;

    for (;;) {
      await sleep(pollMs, signal);
      if (signal.aborted) return { type: "cancelled" };
      const result = await check(docId);
      if (signal.aborted) return { type: "cancelled" };
      if (!result.ok) return failed(result.message);
      if (result.data.status === "done") return { type: "done", draft: result.data.draft };
      if (result.data.status === "ready") break;
      if (now() - startedAt >= timeoutMs) return failed(TIMEOUT_MESSAGE);
    }
  }

  onReview();
  const reviewed = await review(docId);
  if (signal.aborted) return { type: "cancelled" };
  if (reviewed.ok) return { type: "done", draft: reviewed.data.draft };
  return {
    type: "failed",
    message: reviewed.message,
    reviewDocId: NEEDS_NEW_TEXT.has(reviewed.error) ? null : docId,
  };
}

/** setTimeout as a promise that resolves early when the signal aborts. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
}
