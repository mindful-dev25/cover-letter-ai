"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, postJson } from "@/lib/http/client";
import type { Draft, HumanizeReviewed, HumanizeStatus } from "@/lib/schemas/draft";
import { runHumanize, sleep } from "./humanizePoll";

export type HumanizeState =
  | { status: "idle" }
  | { status: "running" }
  /** Undetectable is done; Claude is reviewing its text. */
  | { status: "reviewing" }
  /** With `reviewDocId`, only the review failed, and a retry repeats just that. */
  | { status: "failed"; message: string; reviewDocId: string | null }
  | { status: "skipped"; message: string };

export const isHumanizing = (state: HumanizeState) =>
  state.status === "running" || state.status === "reviewing";

/**
 * Humanizes a version from the browser (NFR-3): submit, poll the status route every 5 s for up
 * to 90 s (FR-23), then have the text reviewed (FR-59). `onDone` gets the draft with its new
 * `humanized` version. `start` with a `reviewDocId` only repeats the review.
 */
export function useHumanize(onDone: (draft: Draft) => void) {
  const [state, setState] = useState<HumanizeState>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  useEffect(() => () => controller.current?.abort(), []);

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setState({ status: "idle" });
  }, []);

  const start = useCallback(
    async (draftId: string, versionId: string, reviewDocId: string | null = null) => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      setState({ status: reviewDocId ? "reviewing" : "running" });

      const query = new URLSearchParams({ draftId, versionId });
      const url = (docId: string) => `/api/humanize/${encodeURIComponent(docId)}`;
      const outcome = await runHumanize({
        submit: () => postJson<{ docId: string }>("/api/humanize", { draftId, versionId }),
        check: (docId) => apiFetch<HumanizeStatus>(`${url(docId)}?${query}`),
        review: (docId) =>
          postJson<HumanizeReviewed>(`${url(docId)}/review`, { draftId, versionId }),
        onReview: () => setState({ status: "reviewing" }),
        sleep,
        now: Date.now,
        signal: current.signal,
        reviewDocId,
      });
      if (outcome.type === "cancelled" || controller.current !== current) return;
      controller.current = null;
      if (outcome.type === "done") {
        setState({ status: "idle" });
        onDoneRef.current(outcome.draft);
      } else if (outcome.type === "skipped") {
        setState({ status: "skipped", message: outcome.message });
      } else {
        const { message, reviewDocId: again } = outcome;
        setState({ status: "failed", message, reviewDocId: again });
      }
    },
    [],
  );

  return { state, start, cancel };
}
