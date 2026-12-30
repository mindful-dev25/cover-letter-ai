"use client";

import { ClipboardListIcon, Loader2Icon, SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { IconChip } from "@/components/layout/IconChip";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, postJson } from "@/lib/http/client";
import { humanizePair } from "@/lib/letter/versions";
import { fieldErrors as toFieldErrors } from "@/lib/schemas/fieldErrors";
import {
  GenerateRequestSchema,
  JOB_DESCRIPTION_LIMITS,
  type Draft,
  isUsedUp,
  pickModel,
  type HumanizeSettings,
  type UsageStatus,
} from "@/lib/schemas/draft";
import type { Resume } from "@/lib/schemas/resume";
import { formatNextAvailable, LimitBadge, limitReachedUsage } from "./LimitBadge";
import { NativeSelect } from "./NativeSelect";
import { ClaudeFields, HumanizerFields, OutputTypeField } from "./OptionFields";
import { ResultPanel, type Flush, type VersionView } from "./ResultPanel";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type GeneratorSettings } from "./settings";
import { useHumanize } from "./useHumanize";
import { useModels } from "./useModels";

type GenerateError = { message: string; retryable: boolean };

/** The Generator: inputs on the left, the draft on the right (FR-13, FR-46, §7). */
export function GeneratorView() {
  const ids = useId();
  const [resumes, setResumes] = useState<Resume[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageStatus | null>(null);
  const [settings, setSettings] = useState<GeneratorSettings>(DEFAULT_SETTINGS);
  // A remembered model that Claude no longer offers gives way to the default.
  const models = useModels();
  const model = models ? pickModel(settings.model, models) : settings.model;
  const [jobDescription, setJobDescription] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<GenerateError | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [view, setView] = useState<VersionView>("humanized");
  // A finished humanization becomes the current version and is shown (FR-26).
  const humanize = useHumanize((humanized) => {
    setDraft(humanized);
    setView("humanized");
  });

  const flushEditor = useRef<Flush | null>(null);

  // `/?draft=<id>` opens a saved draft from History (FR-40); a new draft puts its id there too,
  // so reloading the page keeps it. Plain `/` (the Generator link) starts fresh.
  const draftParam = useSearchParams().get("draft");
  const [opening, setOpening] = useState<{ text: string; error: boolean } | null>(null);
  const shownDraftId = useRef<string | null>(null);
  useEffect(() => {
    shownDraftId.current = draft?.id ?? null;
  }, [draft]);
  const cancelHumanize = humanize.cancel;
  useEffect(() => {
    if (draftParam === shownDraftId.current) return;
    let cancelled = false;
    void (async () => {
      // Keep any unsaved edit of the draft being replaced.
      await flushEditor.current?.();
      cancelHumanize();
      if (cancelled) return;
      if (!draftParam) {
        setDraft(null);
        setOpening(null);
        return;
      }
      setDraft(null);
      setOpening({ text: "Opening your draft…", error: false });
      const result = await apiFetch<{ draft: Draft }>(
        `/api/drafts/${encodeURIComponent(draftParam)}`,
      );
      if (cancelled) return;
      if (!result.ok) {
        return setOpening({
          text:
            result.status === 404
              ? "This draft no longer exists. It may have been deleted."
              : result.message,
          error: true,
        });
      }
      setOpening(null);
      setDraft(result.data.draft);
      setView("humanized");
      // The job description comes back too, so a new draft for the same job is one click away.
      setJobDescription(result.data.draft.jobDescription);
    })();
    return () => {
      cancelled = true;
    };
  }, [draftParam, cancelHumanize]);

  function retryHumanize() {
    if (!draft) return;
    const { original } = humanizePair(draft);
    const reviewDocId = humanize.state.status === "failed" ? humanize.state.reviewDocId : null;
    if (original) void humanize.start(draft.id, original.id, reviewDocId);
  }

  /** A revision or restore made a new current version: show it, and humanize it if asked. */
  function versionCreated(updated: Draft, options: { humanize: boolean }) {
    setDraft(updated);
    setView("humanized");
    if (options.humanize) void humanize.start(updated.id, updated.currentVersionId);
    else humanize.cancel();
  }

  useEffect(() => {
    // Browser-only state: remembered settings, saved resumes and today's usage.
    const stored = loadSettings();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSettings(stored);
    // Loaded separately, so a slow usage check never holds up the resume picker.
    void apiFetch<UsageStatus>("/api/usage").then((result) => {
      if (result.ok) setUsage(result.data);
    });
    void (async () => {
      const list = await apiFetch<{ resumes: Resume[] }>("/api/resumes");
      if (!list.ok) return setLoadError(list.message);
      setResumes(list.data.resumes);
      // Keep the remembered resume if it still exists, otherwise pick the newest.
      const remembered = list.data.resumes.some((r) => r.id === stored.resumeId);
      if (!remembered) {
        setSettings((s) => ({ ...s, resumeId: list.data.resumes[0]?.id ?? null }));
      }
    })();
  }, []);

  function update(patch: Partial<GeneratorSettings>) {
    setSettings((current) => {
      // The writing sample is only edited in Settings, maybe in another tab since this one opened.
      const next = { ...current, voiceSample: loadSettings().voiceSample, ...patch };
      saveSettings(next);
      return next;
    });
  }
  const updateHumanize = (patch: Partial<HumanizeSettings>) =>
    update({ humanize: { ...settings.humanize, ...patch } });

  async function generate() {
    if (busy) return;
    const parsed = GenerateRequestSchema.safeParse({
      resumeId: settings.resumeId ?? "",
      jobDescription,
      outputType: settings.outputType,
      model,
      effort: settings.effort,
      humanize: settings.humanize,
      voiceSample: loadSettings().voiceSample || undefined,
    });
    if (!parsed.success) return setErrors(toFieldErrors(parsed.error));
    setErrors({});
    setError(null);
    setBusy(true);
    // Keep any unsaved edit of the current draft before it is replaced.
    await flushEditor.current?.();
    humanize.cancel();
    const result = await postJson<{ draft: Draft; usage: UsageStatus }>(
      "/api/generate",
      parsed.data,
    );
    setBusy(false);
    if (result.ok) {
      const created = result.data.draft;
      shownDraftId.current = created.id;
      window.history.replaceState(null, "", `/?draft=${created.id}`);
      setDraft(created);
      setOpening(null);
      setView("humanized");
      setUsage(result.data.usage);
      // Only the body is humanized, after the Claude draft is already on screen (FR-21, FR-25).
      if (created.humanize.enabled) void humanize.start(created.id, created.currentVersionId);
      return;
    }
    if (result.error === "daily_limit_reached") {
      const status = limitReachedUsage(result.body);
      setUsage(status);
      const next = status.nextAvailableAt
        ? ` Next draft available ${formatNextAvailable(status.nextAvailableAt)}.`
        : "";
      return setError({ message: `${result.message}${next}`, retryable: false });
    }
    if (result.fieldErrors) setErrors(result.fieldErrors);
    setError({ message: result.message, retryable: result.status !== 400 });
  }

  const outOfDrafts = isUsedUp(usage);
  const noResumes = resumes?.length === 0;
  const jdLength = jobDescription.trim().length;
  const fieldId = (name: string) => `${ids}-${name}`;

  return (
    <div className="grid gap-6 md:grid-cols-2 md:items-start lg:gap-8">
      <Card className="animate-rise min-w-0 [--rise-delay:60ms]">
        <CardHeader>
          <CardTitle role="heading" aria-level={2} className="flex items-center gap-2.5">
            <IconChip icon={ClipboardListIcon} tone="indigo" />
            Inputs
          </CardTitle>
          <CardDescription>
            Choose a resume and paste the job you&apos;re applying for.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-5"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void generate();
            }}
          >
            {/* 1. Resume */}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={fieldId("resume")}>Resume</Label>
              {loadError ? (
                <p className="text-sm text-destructive">{loadError}</p>
              ) : noResumes ? (
                <p className="text-sm text-muted-foreground">
                  No resumes yet.{" "}
                  <Link
                    href="/resumes"
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    Upload one
                  </Link>{" "}
                  to get started.
                </p>
              ) : (
                <NativeSelect
                  id={fieldId("resume")}
                  value={settings.resumeId ?? ""}
                  disabled={resumes === null}
                  aria-invalid={errors.resumeId ? true : undefined}
                  onChange={(e) => update({ resumeId: e.target.value || null })}
                >
                  {resumes === null && <option value="">Loading…</option>}
                  {resumes?.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
              {errors.resumeId && <p className="text-xs text-destructive">{errors.resumeId}</p>}
            </div>

            {/* 2. Job description */}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={fieldId("jd")}>Job description</Label>
              <Textarea
                id={fieldId("jd")}
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                rows={10}
                placeholder="Paste the full job posting here."
                aria-invalid={errors.jobDescription ? true : undefined}
                aria-describedby={fieldId("jd-hint")}
                className="max-h-[50vh]"
              />
              <p
                id={fieldId("jd-hint")}
                className={
                  errors.jobDescription
                    ? "text-xs text-destructive"
                    : "text-xs text-muted-foreground"
                }
              >
                {errors.jobDescription ??
                  `${jdLength.toLocaleString("en-US")} / ${JOB_DESCRIPTION_LIMITS.max.toLocaleString("en-US")} characters (at least ${JOB_DESCRIPTION_LIMITS.min})`}
              </p>
            </div>

            {/* 3–5. Output type, model and effort, humanizer */}
            <div className="flex items-center gap-3 pt-1" aria-hidden>
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Options
              </span>
              <span className="h-px flex-1 bg-border" />
            </div>
            <OutputTypeField
              value={settings.outputType}
              onChange={(outputType) => update({ outputType })}
            />
            <ClaudeFields
              model={model}
              effort={settings.effort}
              models={models}
              onChange={update}
            />
            <HumanizerFields value={settings.humanize} onChange={updateHumanize} />
            {settings.voiceSample.trim() && (
              <p className="text-xs text-muted-foreground">
                Claude writes in the style of your writing sample from Settings.
              </p>
            )}

            {/* 6. Generate */}
            <div className="-mx-5 mt-1 flex flex-col gap-3 border-t px-5 pt-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <Button
                  type="submit"
                  size="lg"
                  className="h-10 px-5 text-sm"
                  disabled={busy || outOfDrafts || noResumes || !resumes}
                >
                  {busy ? (
                    <Loader2Icon aria-hidden className="animate-spin" />
                  ) : (
                    <SparklesIcon aria-hidden />
                  )}
                  {busy ? "Generating…" : "Generate"}
                </Button>
                <LimitBadge usage={usage} />
              </div>
              {error && (
                <div
                  id="generate-error"
                  role="alert"
                  className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
                >
                  <span className="flex-1">{error.message}</span>
                  {error.retryable && !outOfDrafts && (
                    <Button type="submit" variant="outline" size="sm" disabled={busy}>
                      Try again
                    </Button>
                  )}
                </div>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      <ResultPanel
        draft={draft}
        busy={busy}
        emptyNotice={opening}
        humanize={humanize.state}
        view={view}
        onViewChange={setView}
        onHumanize={(versionId) => draft && void humanize.start(draft.id, versionId)}
        onRetryHumanize={retryHumanize}
        onDraftSaved={setDraft}
        usage={usage}
        onUsage={setUsage}
        onVersionCreated={versionCreated}
        flushRef={flushEditor}
      />
    </div>
  );
}
