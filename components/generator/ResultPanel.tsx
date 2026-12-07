"use client";

import { useEffect, useState, type RefObject } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { postJson } from "@/lib/http/client";
import { splitLetter } from "@/lib/letter/split";
import { humanizePair, shownVersion } from "@/lib/letter/versions";
import { CLAUDE_MODELS, OUTPUT_TYPE_LABELS, type Draft } from "@/lib/schemas/draft";
import { cn } from "@/lib/utils";
import { ExportButtons } from "./ExportButtons";
import { FeedbackBox } from "./FeedbackBox";
import { LetterEditor } from "./LetterEditor";
import type { HumanizeState } from "./useHumanize";
import { useDraftEditor } from "./useDraftEditor";
import { VersionHistory } from "./VersionHistory";

const modelLabel = (id: string) => CLAUDE_MODELS.find((m) => m.id === id)?.label ?? id;

export type VersionView = "humanized" | "original";
export type Flush = () => Promise<string | null>;

type Props = {
  draft: Draft | null;
  /** A new draft is being generated. */
  busy: boolean;
  /** Shown instead of the placeholder while there is no draft: opening one, or why it failed. */
  emptyNotice?: { text: string; error: boolean } | null;
  humanize: HumanizeState;
  view: VersionView;
  onViewChange: (view: VersionView) => void;
  onHumanize: (versionId: string) => void;
  onRetryHumanize: () => void;
  /** A manual edit was saved; the editor keeps its text. */
  onDraftSaved: (draft: Draft) => void;
  /** A revision or restore made a new current version. */
  onVersionCreated: (draft: Draft, options: { humanize: boolean }) => void;
  /** Filled with the editor's flush, so generating a new draft saves pending edits first. */
  flushRef: RefObject<Flush | null>;
};

/**
 * The draft: version switch (FR-26), editor (FR-32, FR-33), feedback revisions (FR-28 – FR-31)
 * and version history (FR-34). Revising, humanizing and restoring start from the version shown.
 */
export function ResultPanel(props: Props) {
  const { draft, busy, humanize, view, onViewChange, flushRef } = props;
  const [revising, setRevising] = useState(false);
  const [reviseError, setReviseError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const pair = draft ? humanizePair(draft) : null;
  const shown = draft ? shownVersion(draft, view) : null;
  const working = busy || revising || restoring || humanize.status === "running";
  const editor = useDraftEditor({
    draft,
    shown,
    enabled: !working,
    onSaved: props.onDraftSaved,
  });

  useEffect(() => {
    flushRef.current = editor.flush;
  }, [flushRef, editor.flush]);

  if (!draft || !shown || !pair) {
    return (
      <ResultCard draft={null}>
        {busy ? (
          <p role="status" className="text-sm text-muted-foreground">
            Writing your draft… this usually takes under 15 seconds.
          </p>
        ) : props.emptyNotice ? (
          <p
            role={props.emptyNotice.error ? "alert" : "status"}
            className={
              props.emptyNotice.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"
            }
          >
            {props.emptyNotice.text}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Your draft will appear here after you generate it.
          </p>
        )}
      </ResultCard>
    );
  }

  async function switchView(next: VersionView) {
    if (await editor.flush()) onViewChange(next);
  }

  async function revise(feedback: string): Promise<boolean> {
    if (!draft) return false;
    setReviseError(null);
    setRevising(true);
    const versionId = await editor.flush();
    if (!versionId) {
      setRevising(false);
      setReviseError("Your edit couldn't be saved, so it can't be revised yet. Try again.");
      return false;
    }
    const result = await postJson<{ draft: Draft }>(`/api/drafts/${draft.id}/revise`, {
      versionId,
      feedback,
    });
    setRevising(false);
    if (!result.ok) {
      setReviseError(result.message);
      return false;
    }
    // Humanize the revised body again when the draft's humanizer is on (FR-30).
    props.onVersionCreated(result.data.draft, { humanize: result.data.draft.humanize.enabled });
    return true;
  }

  async function restore(versionId: string): Promise<boolean> {
    if (!draft || !(await editor.flush())) return false;
    setRestoring(true);
    const result = await postJson<{ draft: Draft }>(`/api/drafts/${draft.id}/versions`, {
      kind: "restored",
      versionId,
    });
    setRestoring(false);
    if (!result.ok) {
      toast.error(result.message);
      return false;
    }
    props.onVersionCreated(result.data.draft, { humanize: false });
    toast.success("Version restored. It's now the current version.");
    return true;
  }

  async function humanizeShown() {
    const versionId = await editor.flush();
    if (versionId) props.onHumanize(versionId);
  }

  const canSwitch = Boolean(pair.original && pair.humanized);
  const offerHumanize = shown.kind !== "humanized" && !pair.humanized && humanize.status === "idle";
  const bodyFound = splitLetter(editor.values.text) !== null;

  return (
    <ResultCard draft={draft}>
      {busy && (
        <p role="status" className="text-sm text-muted-foreground">
          Writing your draft… this usually takes under 15 seconds.
        </p>
      )}
      {canSwitch && (
        <div
          role="group"
          aria-label="Version shown"
          className="inline-flex w-fit rounded-lg border p-0.5"
        >
          {(["original", "humanized"] as const).map((option) => {
            const pressed = shown === pair[option];
            return (
              <button
                key={option}
                type="button"
                aria-pressed={pressed}
                disabled={working}
                onClick={() => void switchView(option)}
                className={cn(
                  "rounded-md px-3 py-1 text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60",
                  pressed
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option === "original" ? "Claude original" : "Humanized"}
              </button>
            );
          })}
        </div>
      )}
      <HumanizeNotice state={humanize} onRetry={props.onRetryHumanize} />
      <LetterEditor
        outputType={draft.outputType}
        editor={editor}
        readOnly={working}
        actions={
          offerHumanize && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={working || !bodyFound}
              aria-describedby={bodyFound ? undefined : "humanize-unavailable"}
              onClick={() => void humanizeShown()}
            >
              Humanize
            </Button>
          )
        }
      />
      {offerHumanize && !bodyFound && (
        <p id="humanize-unavailable" className="text-xs text-muted-foreground">
          Humanizing needs the greeting at the top and the “You can see my work at” line after the
          body, so the app can find the body. Put them back to humanize this version.
        </p>
      )}
      <ExportButtons
        draft={draft}
        subject={editor.values.subject}
        text={editor.values.text}
        disabled={busy}
      />
      <FeedbackBox
        busy={revising}
        disabled={busy || restoring || humanize.status === "running"}
        error={reviseError}
        onRevise={revise}
      />
      <VersionHistory draft={draft} disabled={working} onRestore={restore} />
    </ResultCard>
  );
}

function ResultCard({ draft, children }: { draft: Draft | null; children: React.ReactNode }) {
  const title = draft ? [draft.role, draft.company].filter(Boolean).join(" at ") : "";
  return (
    <Card role="region" aria-labelledby="result-heading" className="min-w-0">
      <CardHeader>
        <CardTitle id="result-heading" role="heading" aria-level={2}>
          Result
        </CardTitle>
        {draft && (
          <CardDescription className="flex flex-wrap items-center gap-2">
            <span>{title || "Untitled job"}</span>
            <Badge variant="secondary">{OUTPUT_TYPE_LABELS[draft.outputType]}</Badge>
            <Badge variant="outline">{modelLabel(draft.model)}</Badge>
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">{children}</CardContent>
    </Card>
  );
}

/** Progress, a skip note (FR-24) or a failure with **Retry humanize** (FR-25). */
function HumanizeNotice({ state, onRetry }: { state: HumanizeState; onRetry: () => void }) {
  if (state.status === "running") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Humanizing with Undetectable AI… this can take up to a minute. The Claude draft is shown
        below until it&apos;s done.
      </p>
    );
  }
  if (state.status === "skipped") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {state.message}
      </p>
    );
  }
  if (state.status === "failed") {
    return (
      <div
        id="humanize-error"
        role="alert"
        className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
      >
        <span className="flex-1">Humanizing failed. {state.message}</span>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry humanize
        </Button>
      </div>
    );
  }
  return null;
}
