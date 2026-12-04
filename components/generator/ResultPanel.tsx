import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CLAUDE_MODELS, currentVersion, OUTPUT_TYPE_LABELS, type Draft } from "@/lib/schemas/draft";

const modelLabel = (id: string) => CLAUDE_MODELS.find((m) => m.id === id)?.label ?? id;

/** The generated draft (read-only for now; editing and revisions come later). */
export function ResultPanel({ draft, busy }: { draft: Draft | null; busy: boolean }) {
  const version = draft ? currentVersion(draft) : null;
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
        {draft && version && (
          <>
            {draft.outputType === "email" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="result-subject">Subject</Label>
                <Input id="result-subject" value={version.subject ?? ""} readOnly />
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="result-text">Letter</Label>
              <Textarea
                id="result-text"
                value={version.fullText}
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
