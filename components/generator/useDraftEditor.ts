"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { postJson } from "@/lib/http/client";
import type { Draft, DraftVersion } from "@/lib/schemas/draft";

/** Autosave after 2 seconds without typing (FR-33). */
export const AUTOSAVE_MS = 2_000;

export type EditorValues = { subject: string; text: string };
const valuesOf = (v: DraftVersion | null): EditorValues => ({
  subject: v?.subject ?? "",
  text: v?.fullText ?? "",
});
const same = (a: EditorValues, b: EditorValues) => a.subject === b.subject && a.text === b.text;

/**
 * Plain-text editing of the shown version (FR-32, FR-33). Save and autosave send the text to
 * `POST /api/drafts/:id/versions`; the first save of an editing session creates an `edited`
 * version and later ones update it in place (plan.md §2.8). A version made elsewhere
 * (a revision, humanizing, a restore, the version switch) loads into the editor fresh.
 *
 * The refs hold what async code needs right away; the state mirrors them for rendering.
 */
export function useDraftEditor({
  draft,
  shown,
  enabled,
  onSaved,
}: {
  draft: Draft | null;
  shown: DraftVersion | null;
  /** False while something else is changing the draft (generating, revising, humanizing). */
  enabled: boolean;
  onSaved: (draft: Draft) => void;
}) {
  const [values, setValues] = useState(() => valuesOf(shown));
  const [saved, setSaved] = useState(() => valuesOf(shown));
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const live = useRef({
    base: shown?.id ?? null,
    session: null as string | null,
    values: valuesOf(shown),
    saved: valuesOf(shown),
    draft,
    onSaved,
    inFlight: null as Promise<string | null> | null,
  });

  useLayoutEffect(() => {
    live.current.draft = draft;
    live.current.onSaved = onSaved;
  });

  const shownId = shown?.id ?? null;
  useLayoutEffect(() => {
    const c = live.current;
    if (shownId === c.base || shownId === c.session) return;
    const loaded = valuesOf(shown);
    Object.assign(c, { base: shownId, session: null, values: loaded, saved: loaded });
    setValues(loaded);
    setSaved(loaded);
    setStatus("idle");
    setError(null);
    setSavedAt(null);
  }, [shownId, shown]);

  const change = useCallback((patch: Partial<EditorValues>) => {
    const c = live.current;
    c.values = { ...c.values, ...patch };
    setValues(c.values);
    setStatus((s) => (s === "error" ? "idle" : s));
    setError(null);
  }, []);

  /**
   * Saves pending changes now. Resolves to the id of the version holding the editor's text
   * (null if saving failed), so revising or humanizing can start from it.
   */
  const flush = useCallback(async (): Promise<string | null> => {
    const c = live.current;
    while (c.inFlight) await c.inFlight;
    const d = c.draft;
    if (!d || !c.base) return null;
    if (same(c.values, c.saved)) return c.session ?? c.base;

    const sent = c.values;
    setStatus("saving");
    setError(null);
    const run = (async () => {
      const result = await postJson<{ draft: Draft }>(`/api/drafts/${d.id}/versions`, {
        kind: "edited",
        baseVersionId: c.base,
        replaceVersionId: c.session,
        subject: d.outputType === "email" ? sent.subject : null,
        fullText: sent.text,
      });
      if (!result.ok) {
        setStatus("error");
        setError(result.message);
        return null;
      }
      const updated = result.data.draft;
      c.session = updated.currentVersionId;
      c.saved = sent;
      c.draft = updated;
      setSaved(sent);
      setStatus("idle");
      setSavedAt(new Date());
      c.onSaved(updated);
      return c.session;
    })();
    c.inFlight = run;
    try {
      return await run;
    } finally {
      c.inFlight = null;
    }
  }, []);

  const dirty = !same(values, saved);
  useEffect(() => {
    if (!enabled || !dirty || status !== "idle") return;
    const timer = setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [values, enabled, dirty, status, flush]);

  // Warn before leaving the page with unsaved text.
  useEffect(() => {
    if (!dirty && status !== "saving") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, status]);

  return { values, change, dirty, status, error, savedAt, flush };
}
export type DraftEditor = ReturnType<typeof useDraftEditor>;
