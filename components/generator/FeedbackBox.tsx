import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FEEDBACK_MAX_CHARS, isUsedUp, type UsageStatus } from "@/lib/schemas/draft";

type Props = {
  busy: boolean;
  disabled: boolean;
  error: string | null;
  /** Today's usage: a guest's revisions count toward the daily limit, the owner's don't. */
  usage: UsageStatus | null;
  /** Resolves true when the revision worked, so the box can be cleared. */
  onRevise: (feedback: string) => Promise<boolean>;
};

/** Feedback and **Revise** (FR-28). Can be used any number of times (FR-31). */
export function FeedbackBox({ busy, disabled: blocked, error, usage, onRevise }: Props) {
  const [feedback, setFeedback] = useState("");
  const tooLong = feedback.length > FEEDBACK_MAX_CHARS;
  const usedUp = isUsedUp(usage);
  const disabled = blocked || usedUp;
  const hint = usedUp
    ? "You've used today's drafts and revisions, so revising is paused until one frees up."
    : usage && !usage.unlimited
      ? "Claude rewrites the body of the letter shown above. Each revision uses one of today's drafts."
      : "Claude rewrites the body of the letter shown above.";

  async function submit() {
    if (!feedback.trim() || tooLong || busy || disabled) return;
    if (await onRevise(feedback.trim())) setFeedback("");
  }

  return (
    <form
      className="flex flex-col gap-1.5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Label htmlFor="feedback" className="font-semibold">
        Feedback
      </Label>
      <Textarea
        id="feedback"
        value={feedback}
        onChange={(e) => setFeedback(e.target.value)}
        rows={3}
        placeholder="For example: mention my React Native experience, or make it less formal."
        aria-invalid={tooLong ? true : undefined}
        aria-describedby="feedback-hint"
      />
      <p
        id="feedback-hint"
        className={tooLong ? "text-xs text-destructive" : "text-xs text-muted-foreground"}
      >
        {tooLong
          ? `Keep the feedback under ${FEEDBACK_MAX_CHARS.toLocaleString("en-US")} characters.`
          : hint}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={busy || disabled || !feedback.trim() || tooLong}>
          {busy ? "Revising…" : "Revise"}
        </Button>
        {busy && (
          <p role="status" className="text-xs text-muted-foreground">
            Claude is revising your draft…
          </p>
        )}
      </div>
      {error && (
        <div
          id="revise-error"
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
        >
          <span className="flex-1">{error}</span>
          {!usedUp && (
            <Button type="submit" variant="outline" size="sm" disabled={busy || disabled}>
              Try again
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
