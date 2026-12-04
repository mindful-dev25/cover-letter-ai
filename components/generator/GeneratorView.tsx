"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, postJson } from "@/lib/http/client";
import { humanizePair } from "@/lib/letter/versions";
import { fieldErrors as toFieldErrors } from "@/lib/schemas/fieldErrors";
import {
  CLAUDE_MODELS,
  GenerateRequestSchema,
  HUMANIZER_MODELS,
  HUMANIZER_STRENGTHS,
  JOB_DESCRIPTION_LIMITS,
  OUTPUT_TYPE_LABELS,
  OUTPUT_TYPES,
  READABILITY_LEVELS,
  type ClaudeModel,
  type Draft,
  type HumanizeSettings,
  type OutputType,
  type UsageStatus,
} from "@/lib/schemas/draft";
import type { Resume } from "@/lib/schemas/resume";
import { formatNextAvailable, LimitBadge } from "./LimitBadge";
import { NativeSelect } from "./NativeSelect";
import { ResultPanel, type Flush, type VersionView } from "./ResultPanel";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type GeneratorSettings } from "./settings";
import { useHumanize } from "./useHumanize";

type GenerateError = { message: string; retryable: boolean };

/** The Generator: inputs on the left, the draft on the right (FR-13, FR-46, §7). */
export function GeneratorView() {
  const ids = useId();
  const [resumes, setResumes] = useState<Resume[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageStatus | null>(null);
  const [settings, setSettings] = useState<GeneratorSettings>(DEFAULT_SETTINGS);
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

  function retryHumanize() {
    if (!draft) return;
    const { original } = humanizePair(draft);
    if (original) void humanize.start(draft.id, original.id);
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
    void (async () => {
      const [list, usageResult] = await Promise.all([
        apiFetch<{ resumes: Resume[] }>("/api/resumes"),
        apiFetch<UsageStatus>("/api/usage"),
      ]);
      if (usageResult.ok) setUsage(usageResult.data);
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
      const next = { ...current, ...patch };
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
      model: settings.model,
      humanize: settings.humanize,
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
      setDraft(created);
      setView("humanized");
      setUsage(result.data.usage);
      // Only the body is humanized, after the Claude draft is already on screen (FR-21, FR-25).
      if (created.humanize.enabled) void humanize.start(created.id, created.currentVersionId);
      return;
    }
    if (result.error === "daily_limit_reached") {
      const status = result.body as unknown as UsageStatus;
      setUsage({ limit: status.limit, remaining: 0, nextAvailableAt: status.nextAvailableAt });
      const next = status.nextAvailableAt
        ? ` Next draft available ${formatNextAvailable(status.nextAvailableAt)}.`
        : "";
      return setError({ message: `${result.message}${next}`, retryable: false });
    }
    if (result.fieldErrors) setErrors(result.fieldErrors);
    setError({ message: result.message, retryable: result.status !== 400 });
  }

  const outOfDrafts = usage?.remaining === 0;
  const noResumes = resumes?.length === 0;
  const jdLength = jobDescription.trim().length;
  const fieldId = (name: string) => `${ids}-${name}`;

  return (
    <div className="grid gap-6 md:grid-cols-2 md:items-start">
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Inputs
          </CardTitle>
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
                  <Link href="/resumes" className="underline underline-offset-4">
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

            {/* 3. Output type */}
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Output type</legend>
              <RadioGroup
                value={settings.outputType}
                onValueChange={(value) => update({ outputType: value as OutputType })}
                className="flex gap-6"
              >
                {OUTPUT_TYPES.map((type) => (
                  <div key={type} className="flex items-center gap-2">
                    <RadioGroupItem value={type} id={fieldId(type)} />
                    <Label htmlFor={fieldId(type)}>{OUTPUT_TYPE_LABELS[type]}</Label>
                  </div>
                ))}
              </RadioGroup>
            </fieldset>

            {/* 4. Model */}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={fieldId("model")}>Claude model</Label>
              <NativeSelect
                id={fieldId("model")}
                value={settings.model}
                onChange={(e) => update({ model: e.target.value as ClaudeModel })}
              >
                {CLAUDE_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </NativeSelect>
            </div>

            {/* 5. Humanizer */}
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor={fieldId("humanize")}>Humanize with Undetectable AI</Label>
                <Switch
                  id={fieldId("humanize")}
                  checked={settings.humanize.enabled}
                  onCheckedChange={(enabled) => updateHumanize({ enabled })}
                />
              </div>
              {settings.humanize.enabled && (
                <>
                  <p className="text-xs text-muted-foreground">
                    Only the 2–3 sentence body is sent; the greeting, link and sign-off stay as they
                    are.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={fieldId("readability")}>Readability</Label>
                      <NativeSelect
                        id={fieldId("readability")}
                        value={settings.humanize.readability}
                        onChange={(e) =>
                          updateHumanize({
                            readability: e.target.value as HumanizeSettings["readability"],
                          })
                        }
                      >
                        {READABILITY_LEVELS.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={fieldId("strength")}>Strength</Label>
                      <NativeSelect
                        id={fieldId("strength")}
                        value={settings.humanize.strength}
                        onChange={(e) =>
                          updateHumanize({
                            strength: e.target.value as HumanizeSettings["strength"],
                          })
                        }
                      >
                        {HUMANIZER_STRENGTHS.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={fieldId("hmodel")}>Humanizer model</Label>
                      <NativeSelect
                        id={fieldId("hmodel")}
                        value={settings.humanize.model}
                        onChange={(e) =>
                          updateHumanize({ model: e.target.value as HumanizeSettings["model"] })
                        }
                      >
                        {HUMANIZER_MODELS.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </NativeSelect>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* 6. Generate */}
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={busy || outOfDrafts || noResumes || !resumes}>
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
        humanize={humanize.state}
        view={view}
        onViewChange={setView}
        onHumanize={(versionId) => draft && void humanize.start(draft.id, versionId)}
        onRetryHumanize={retryHumanize}
        onDraftSaved={setDraft}
        onVersionCreated={versionCreated}
        flushRef={flushEditor}
      />
    </div>
  );
}
