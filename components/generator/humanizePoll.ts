import type { ApiResult } from "@/lib/http/client";
import type { Draft, HumanizeStatus } from "@/lib/schemas/draft";

/** Poll every 5 s and give up after 90 s (FR-23). */
export const HUMANIZE_POLL_MS = 5_000;
export const HUMANIZE_TIMEOUT_MS = 90_000;

export type HumanizeOutcome =
  | { type: "done"; draft: Draft }
  | { type: "failed"; message: string }
  | { type: "skipped"; message: string }
  | { type: "cancelled" };

type Steps = {
  submit: () => Promise<ApiResult<{ docId: string }>>;
  check: (docId: string) => Promise<ApiResult<HumanizeStatus>>;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
  signal: AbortSignal;
  pollMs?: number;
  timeoutMs?: number;
};

export const TIMEOUT_MESSAGE =
  "Undetectable AI didn't finish within 90 seconds. The Claude draft is shown; you can retry.";

/**
 * Submits a body for humanizing and polls until Undetectable is done, fails, or the time is up.
 * The last check happens at or after the deadline, so a document finishing just in time counts.
 */
export async function runHumanize({
  submit,
  check,
  sleep,
  now,
  signal,
  pollMs = HUMANIZE_POLL_MS,
  timeoutMs = HUMANIZE_TIMEOUT_MS,
}: Steps): Promise<HumanizeOutcome> {
  const startedAt = now();
  const submitted = await submit();
  if (signal.aborted) return { type: "cancelled" };
  if (!submitted.ok) {
    return submitted.error === "too_short"
      ? { type: "skipped", message: submitted.message }
      : { type: "failed", message: submitted.message };
  }

  for (;;) {
    await sleep(pollMs, signal);
    if (signal.aborted) return { type: "cancelled" };
    const result = await check(submitted.data.docId);
    if (signal.aborted) return { type: "cancelled" };
    if (!result.ok) return { type: "failed", message: result.message };
    if (result.data.status === "done") return { type: "done", draft: result.data.draft };
    if (now() - startedAt >= timeoutMs) return { type: "failed", message: TIMEOUT_MESSAGE };
  }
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
