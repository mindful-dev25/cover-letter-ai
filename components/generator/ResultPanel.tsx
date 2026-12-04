import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { humanizePair } from "@/lib/letter/versions";
import { CLAUDE_MODELS, currentVersion, OUTPUT_TYPE_LABELS, type Draft } from "@/lib/schemas/draft";
import { cn } from "@/lib/utils";
import type { HumanizeState } from "./useHumanize";

const modelLabel = (id: string) => CLAUDE_MODELS.find((m) => m.id === id)?.label ?? id;

export type VersionView = "humanized" | "original";

type Props = {
  draft: Draft | null;
  busy: boolean;
  humanize: HumanizeState;
  view: VersionView;
  onViewChange: (view: VersionView) => void;
  onRetryHumanize: () => void;
};

/** The draft, with the *Claude original* / *Humanized* switch (FR-26) and humanizer status. */
export function ResultPanel({ draft, busy, humanize, view, onViewChange, onRetryHumanize }: Props) {
  const pair = draft ? humanizePair(draft) : null;
  const canSwitch = Boolean(pair?.original && pair.humanized);
  const shown =
    draft && pair
      ? ((view === "humanized" ? pair.humanized : pair.original) ??
        pair.original ??
        currentVersion(draft))
      : null;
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
      <CardContent className="flex flex-col gap-4">
        {busy && (
          <p role="status" className="text-sm text-muted-foreground">
            Writing your draft… this usually takes under 15 seconds.
          </p>
        )}
        {!busy && !draft && (
          <p className="text-sm text-muted-foreground">
            Your draft will appear here after you generate it.
          </p>
        )}
        {draft && shown && (
          <>
            {canSwitch && (
              <div
                role="group"
                aria-label="Version shown"
                className="inline-flex w-fit rounded-lg border p-0.5"
              >
                {(["original", "humanized"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={shown === pair?.[option]}
                    onClick={() => onViewChange(option)}
                    className={cn(
                      "rounded-md px-3 py-1 text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                      shown === pair?.[option]
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option === "original" ? "Claude original" : "Humanized"}
                  </button>
                ))}
              </div>
            )}
            <HumanizeNotice state={humanize} onRetry={onRetryHumanize} />
            {draft.outputType === "email" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="result-subject">Subject</Label>
                <Input id="result-subject" value={shown.subject ?? ""} readOnly />
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="result-text">Letter</Label>
              <Textarea
                id="result-text"
                value={shown.fullText}
                readOnly
                rows={14}
                className="font-sans leading-relaxed"
              />
            </div>
          </>
        )}
      </CardContent>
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
