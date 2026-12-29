import { describe, expect, it, vi } from "vitest";
import {
  HUMANIZE_POLL_MS,
  runHumanize,
  sleep,
  TIMEOUT_MESSAGE,
} from "@/components/generator/humanizePoll";
import type { ApiResult } from "@/lib/http/client";
import type { Draft, HumanizeReviewed, HumanizeStatus } from "@/lib/schemas/draft";

const draft = { id: "d1" } as Draft;
const ok = <T>(data: T): ApiResult<T> => ({ ok: true, data });
const fail = (error: string, message: string): ApiResult<never> => ({
  ok: false,
  status: 400,
  error,
  message,
  body: {},
});

/** A fake clock: each sleep moves time forward instead of waiting. */
function steps(
  checks: ApiResult<HumanizeStatus>[],
  submit = ok({ docId: "doc-1" }),
  reviewed: ApiResult<HumanizeReviewed> = ok({ draft }),
) {
  let time = 0;
  const controller = new AbortController();
  const check = vi.fn(async () => checks.shift() ?? ok<HumanizeStatus>({ status: "pending" }));
  const review = vi.fn(async () => reviewed);
  const submitted = vi.fn(async () => submit);
  const onReview = vi.fn();
  return {
    controller,
    check,
    review,
    submitted,
    onReview,
    run: (reviewDocId: string | null = null) =>
      runHumanize({
        submit: submitted,
        check,
        review,
        onReview,
        reviewDocId,
        sleep: async (ms) => {
          time += ms;
        },
        now: () => time,
        signal: controller.signal,
      }),
  };
}

describe("runHumanize", () => {
  it("polls until the document is ready, then has it reviewed (FR-23, FR-59)", async () => {
    const s = steps([ok({ status: "pending" }), ok({ status: "ready" })]);
    expect(await s.run()).toEqual({ type: "done", draft });
    expect(s.check).toHaveBeenCalledTimes(2);
    expect(s.check).toHaveBeenCalledWith("doc-1");
    expect(s.onReview).toHaveBeenCalledTimes(1);
    expect(s.review).toHaveBeenCalledWith("doc-1");
  });

  it("doesn't review a document that already was", async () => {
    const s = steps([ok({ status: "done", draft })]);
    expect(await s.run()).toEqual({ type: "done", draft });
    expect(s.review).not.toHaveBeenCalled();
  });

  it("repeats only a review that failed, but humanizes a rejected text again", async () => {
    const failing = (code: string) =>
      steps([ok({ status: "ready" })], undefined, fail(code, "No good."));
    expect(await failing("review_overloaded").run()).toEqual({
      type: "failed",
      message: "No good.",
      reviewDocId: "doc-1",
    });
    expect(await failing("review_rejected").run()).toMatchObject({ reviewDocId: null });

    const again = steps([]);
    expect(await again.run("doc-1")).toEqual({ type: "done", draft });
    expect(again.submitted).not.toHaveBeenCalled();
    expect(again.check).not.toHaveBeenCalled();
  });

  it("gives up after 90 seconds, checking once at the deadline", async () => {
    const s = steps([]);
    expect(await s.run()).toEqual({
      type: "failed",
      message: TIMEOUT_MESSAGE,
      reviewDocId: null,
    });
    expect(s.check).toHaveBeenCalledTimes(90_000 / HUMANIZE_POLL_MS);
  });

  it("accepts a document that finishes on the last check", async () => {
    const checks = Array.from({ length: 17 }, () => ok<HumanizeStatus>({ status: "pending" }));
    const s = steps([...checks, ok({ status: "ready" })]);
    expect(await s.run()).toEqual({ type: "done", draft });
  });

  it("reports a failed submit or check (FR-25)", async () => {
    const out = fail("humanize_no_credits", "Out of credits.");
    expect(await steps([], out).run()).toEqual({
      type: "failed",
      message: "Out of credits.",
      reviewDocId: null,
    });
    const s = steps([ok({ status: "pending" }), fail("humanize_unavailable", "Down.")]);
    expect(await s.run()).toEqual({ type: "failed", message: "Down.", reviewDocId: null });
  });

  it("skips a body that is too short (FR-24)", async () => {
    const s = steps([], fail("too_short", "Not humanized."));
    expect(await s.run()).toEqual({ type: "skipped", message: "Not humanized." });
    expect(s.check).not.toHaveBeenCalled();
  });

  it("stops when cancelled", async () => {
    const s = steps([]);
    s.controller.abort();
    expect(await s.run()).toEqual({ type: "cancelled" });
  });
});

describe("sleep", () => {
  it("resolves early when aborted", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const done = vi.fn();
    void sleep(5_000, controller.signal).then(done);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
