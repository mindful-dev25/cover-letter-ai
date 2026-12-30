"use client";

import { FileTextIcon, Loader2Icon, MailIcon, PenLineIcon } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import { toast } from "sonner";
import { IconChip } from "@/components/layout/IconChip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { postJson } from "@/lib/http/client";
import { splitLetter } from "@/lib/letter/split";
import { humanizePair, shownVersion } from "@/lib/letter/versions";
import {
  CLAUDE_MODELS,
  OUTPUT_TYPE_LABELS,
  type Draft,
  type UsageStatus,
} from "@/lib/schemas/draft";
import { cn } from "@/lib/utils";
import { ExportButtons } from "./ExportButtons";
import { FeedbackBox } from "./FeedbackBox";
import { formatNextAvailable, limitReachedUsage } from "./LimitBadge";
import { LetterEditor } from "./LetterEditor";
import { QuestionsPanel } from "./QuestionsPanel";
import { isHumanizing, type HumanizeState } from "./useHumanize";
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
  /** Today's usage; a guest's revisions count toward the daily limit. */
  usage: UsageStatus | null;
  /** A revision used (or was refused) one of today's drafts. */
  onUsage: (usage: UsageStatus) => void;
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
  const working = busy || revising || restoring || isHumanizing(humanize);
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
          <WritingPlaceholder />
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
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-primary/25 bg-accent/40 px-6 py-12 text-center">
            <IconChip icon={PenLineIcon} tone="violet" size="lg" />
            <p className="max-w-xs text-sm text-muted-foreground">
              Your draft will appear here after you generate it.
            </p>
          </div>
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
    const result = await postJson<{ draft: Draft; usage: UsageStatus }>(
      `/api/drafts/${draft.id}/revise`,
      { versionId, feedback },
    );
    setRevising(false);
    if (!result.ok) {
      if (result.error === "daily_limit_reached") {
        const usage = limitReachedUsage(result.body);
        props.onUsage(usage);
        const next = usage.nextAvailableAt
          ? ` Next one available ${formatNextAvailable(usage.nextAvailableAt)}.`
          : "";
        setReviseError(`${result.message}${next}`);
        return false;
      }
      setReviseError(result.message);
      return false;
    }
    props.onUsage(result.data.usage);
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
      {busy && <WritingPlaceholder />}
      {canSwitch && (
        <div
          role="group"
          aria-label="Version shown"
          className="inline-flex w-fit rounded-full border bg-muted/60 p-1"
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
                  "rounded-full px-3.5 py-1 text-sm transition-all focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60",
                  pressed
                    ? "bg-primary text-primary-foreground shadow-sm"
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
        subjectOptions={shown?.subjectOptions}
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
      <div className="-mx-5 border-t px-5 pt-5">
        <FeedbackBox
          busy={revising}
          disabled={busy || restoring || isHumanizing(humanize)}
          error={reviseError}
          usage={props.usage}
          onRevise={revise}
        />
      </div>
      <div className="-mx-5 border-t px-5 pt-5">
        <QuestionsPanel
          key={draft.id}
          draft={draft}
          disabled={working}
          usage={props.usage}
          onUsage={props.onUsage}
          onSaved={props.onDraftSaved}
          flush={editor.flush}
        />
      </div>
      <div className="-mx-5 border-t px-5 pt-5">
        <VersionHistory draft={draft} disabled={working} onRestore={restore} />
      </div>
    </ResultCard>
  );
}

function ResultCard({ draft, children }: { draft: Draft | null; children: React.ReactNode }) {
  const title = draft ? [draft.role, draft.company].filter(Boolean).join(" at ") : "";
  return (
    <Card
      role="region"
      aria-labelledby="result-heading"
      className="animate-rise min-w-0 [--rise-delay:120ms]"
    >
      <CardHeader>
        <CardTitle
          id="result-heading"
          role="heading"
          aria-level={2}
          className="flex items-center gap-2.5"
        >
          <IconChip icon={draft?.outputType === "email" ? MailIcon : FileTextIcon} tone="violet" />
          Result
        </CardTitle>
        {draft ? (
          <CardDescription className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{title || "Untitled job"}</span>
            <Badge variant="secondary">{OUTPUT_TYPE_LABELS[draft.outputType]}</Badge>
            <Badge variant="outline">{modelLabel(draft.model)}</Badge>
          </CardDescription>
        ) : (
          <CardDescription>
            Your letter or email, ready to edit, revise and download.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent key={draft?.id ?? "empty"} className="animate-rise flex flex-col gap-5">
        {children}
      </CardContent>
    </Card>
  );
}

/** Shown while Claude writes: a spinner and a sketch of the letter to come. */
function WritingPlaceholder() {
  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="flex items-center gap-2 text-sm font-medium text-primary">
        <Loader2Icon aria-hidden className="size-4 animate-spin" />
        Writing your draft… this usually takes under 15 seconds.
      </p>
      <div
        aria-hidden
        className="flex animate-pulse flex-col gap-2.5 rounded-xl border bg-muted/40 p-4"
      >
        <span className="h-3 w-1/4 rounded-full bg-primary/15" />
        <span className="h-3 w-full rounded-full bg-primary/10" />
        <span className="h-3 w-11/12 rounded-full bg-primary/10" />
        <span className="h-3 w-4/5 rounded-full bg-primary/10" />
        <span className="h-3 w-1/3 rounded-full bg-primary/15" />
      </div>
    </div>
  );
}

/**
 * Progress, a skip note (FR-24) or a failure with **Retry humanize** (FR-25), or **Retry review**
 * when the humanized text is there and only its review failed (FR-59).
 */
function HumanizeNotice({ state, onRetry }: { state: HumanizeState; onRetry: () => void }) {
  if (state.status === "running" || state.status === "reviewing") {
    return (
      <p
        role="status"
        className="flex items-start gap-2 rounded-lg bg-accent/60 px-3 py-2 text-sm text-accent-foreground"
      >
        <Loader2Icon aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin" />
        <span>
          {state.status === "running"
            ? "Humanizing with Undetectable AI… this can take up to a minute. Claude then reviews the text."
            : "Reviewing the humanized text… Claude compares it with your resume and the job description, and corrects only sentences that went wrong."}{" "}
          The Claude draft is shown below until it&apos;s done.
        </span>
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
        <span className="flex-1">
          {state.reviewDocId
            ? "The humanized text couldn't be reviewed, so the Claude draft is shown."
            : "Humanizing failed."}{" "}
          {state.message}
        </span>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {state.reviewDocId ? "Retry review" : "Retry humanize"}
        </Button>
      </div>
    );
  }
  return null;
}
