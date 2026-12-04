"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, postJson } from "@/lib/http/client";
import type { Draft, HumanizeStatus } from "@/lib/schemas/draft";
import { runHumanize, sleep } from "./humanizePoll";

export type HumanizeState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "failed"; message: string }
  | { status: "skipped"; message: string };

/**
 * Humanizes a version from the browser (NFR-3): submit, then poll the status route every 5 s
 * for up to 90 s (FR-23). `onDone` gets the draft with its new `humanized` version.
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

  const start = useCallback(async (draftId: string, versionId: string) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setState({ status: "running" });

    const query = new URLSearchParams({ draftId, versionId });
    const outcome = await runHumanize({
      submit: () => postJson<{ docId: string }>("/api/humanize", { draftId, versionId }),
      check: (docId) =>
        apiFetch<HumanizeStatus>(`/api/humanize/${encodeURIComponent(docId)}?${query}`),
      sleep,
      now: Date.now,
      signal: current.signal,
    });
    if (outcome.type === "cancelled" || controller.current !== current) return;
    controller.current = null;
    if (outcome.type === "done") {
      setState({ status: "idle" });
      onDoneRef.current(outcome.draft);
    } else {
      setState({ status: outcome.type, message: outcome.message });
    }
  }, []);

  return { state, start, cancel };
}
