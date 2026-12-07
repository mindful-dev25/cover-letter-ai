import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Draft, DraftVersion } from "@/lib/schemas/draft";
import { cn } from "@/lib/utils";

export const VERSION_KIND_LABELS: Record<DraftVersion["kind"], string> = {
  generated: "Generated",
  humanized: "Humanized",
  revised: "Revised",
  edited: "Manual edit",
  restored: "Restored",
};

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

type Props = {
  draft: Draft;
  disabled: boolean;
  onRestore: (versionId: string) => Promise<boolean>;
};

/** The draft's versions, newest first: view any of them and restore it (FR-34). */
export function VersionHistory({ draft, disabled, onRestore }: Props) {
  const [viewing, setViewing] = useState<DraftVersion | null>(null);
  const [restoring, setRestoring] = useState(false);
  const versions = [...draft.versions].reverse();

  async function restore(version: DraftVersion) {
    setRestoring(true);
    const ok = await onRestore(version.id);
    setRestoring(false);
    if (ok) setViewing(null);
  }

  return (
    <section aria-labelledby="history-heading" className="flex flex-col gap-2">
      <h3 id="history-heading" className="text-sm font-semibold">
        Version history
      </h3>
      <ol
        className="flex flex-col divide-y overflow-hidden rounded-xl border"
        aria-label="Versions"
      >
        {versions.map((version, i) => {
          const current = version.id === draft.currentVersionId;
          return (
            <li
              key={version.id}
              className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 transition-colors hover:bg-accent/40",
                current && "bg-accent/30",
              )}
            >
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">
                    {versions.length - i}. {VERSION_KIND_LABELS[version.kind]}
                  </span>
                  <time dateTime={version.createdAt} className="text-xs text-muted-foreground">
                    {formatTime(version.createdAt)}
                  </time>
                  {current && <Badge variant="success">Current</Badge>}
                </span>
                {version.feedback && (
                  <span className="truncate text-xs text-muted-foreground" title={version.feedback}>
                    “{version.feedback}”
                  </span>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`View version ${versions.length - i}`}
                onClick={() => setViewing(version)}
              >
                View
              </Button>
            </li>
          );
        })}
      </ol>

      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        {viewing && (
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>
                {VERSION_KIND_LABELS[viewing.kind]}, {formatTime(viewing.createdAt)}
              </DialogTitle>
              <DialogDescription>
                {viewing.feedback ? `Feedback: “${viewing.feedback}”` : "A saved version."}
              </DialogDescription>
            </DialogHeader>
            {viewing.subject && (
              <p className="text-sm">
                <span className="font-medium">Subject:</span> {viewing.subject}
              </p>
            )}
            <div
              className="max-h-[50vh] overflow-y-auto rounded-lg border bg-muted/30 p-3 text-sm leading-relaxed whitespace-pre-wrap"
              data-testid="version-text"
            >
              {viewing.fullText}
            </div>
            <DialogFooter showCloseButton>
              {viewing.id !== draft.currentVersionId && (
                <Button
                  type="button"
                  disabled={disabled || restoring}
                  onClick={() => void restore(viewing)}
                >
                  {restoring ? "Restoring…" : "Restore this version"}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
