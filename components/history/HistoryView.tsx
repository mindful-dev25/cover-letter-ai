"use client";

import { Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/http/client";
import { OUTPUT_TYPE_LABELS, type DraftSummary } from "@/lib/schemas/draft";
import { filterDrafts } from "./filterDrafts";

const titleOf = (d: DraftSummary) =>
  [d.role, d.company].filter(Boolean).join(" at ") || "Untitled job";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** Saved drafts, newest first, with search, open and delete (FR-40, FR-41). */
export function HistoryView() {
  const [drafts, setDrafts] = useState<DraftSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<DraftSummary | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const result = await apiFetch<{ drafts: DraftSummary[] }>("/api/drafts");
      if (result.ok) setDrafts(result.data.drafts);
      else setLoadError(result.message);
    })();
  }, []);

  const shown = useMemo(() => filterDrafts(drafts ?? [], query), [drafts, query]);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    const result = await apiFetch<void>(`/api/drafts/${deleting.id}`, { method: "DELETE" });
    setBusy(false);
    // Already gone counts as deleted.
    if (result.ok || result.status === 404) {
      setDrafts((list) => list?.filter((d) => d.id !== deleting.id) ?? null);
      toast.success(`Deleted “${titleOf(deleting)}”.`);
      setDeleting(null);
    } else {
      toast.error(result.message);
    }
  }

  if (loadError) return <p className="text-sm text-destructive">{loadError}</p>;
  if (drafts === null) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading your drafts…
      </p>
    );
  }
  if (drafts.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No drafts yet.{" "}
        <Link href="/" className="underline underline-offset-4">
          Generate one
        </Link>{" "}
        and it will be saved here.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex max-w-md flex-col gap-1.5">
        <Label htmlFor="history-search">Search by company or role</Label>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id="history-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Acme or Frontend"
            className="pl-8"
          />
        </div>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {query.trim()
          ? `${shown.length} of ${drafts.length} drafts match.`
          : `${drafts.length} ${drafts.length === 1 ? "draft" : "drafts"}, newest first.`}
      </p>

      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">No drafts match “{query.trim()}”.</p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Drafts">
          {shown.map((d) => (
            <li key={d.id}>
              <Card size="sm">
                <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <Link
                      href={`/?draft=${d.id}`}
                      className="truncate font-medium underline-offset-4 hover:underline"
                    >
                      {titleOf(d)}
                    </Link>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant="secondary">{OUTPUT_TYPE_LABELS[d.outputType]}</Badge>
                      <span>Resume: {d.resumeLabel}</span>
                      <time dateTime={d.createdAt}>{formatDate(d.createdAt)}</time>
                      {d.updatedAt !== d.createdAt && (
                        <span>
                          · changed <time dateTime={d.updatedAt}>{formatDate(d.updatedAt)}</time>
                        </span>
                      )}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete ${titleOf(d)}`}
                    onClick={() => setDeleting(d)}
                  >
                    <Trash2 aria-hidden />
                    Delete
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {deleting && (
        <AlertDialog open onOpenChange={(open) => !open && !busy && setDeleting(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{titleOf(deleting)}”?</AlertDialogTitle>
              <AlertDialogDescription>
                The draft and all its versions are removed and can’t be recovered. It doesn’t give
                back a daily draft.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => void confirmDelete()}
                disabled={busy}
              >
                {busy ? "Deleting…" : "Delete"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
