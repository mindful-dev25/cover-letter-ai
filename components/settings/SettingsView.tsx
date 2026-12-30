"use client";

import {
  CheckIcon,
  CoinsIcon,
  GaugeIcon,
  KeyRoundIcon,
  PenLineIcon,
  RefreshCw,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";
import { IconChip } from "@/components/layout/IconChip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { SettingsStatus } from "@/app/api/settings/route";
import { LimitBadge } from "@/components/generator/LimitBadge";
import { useViewer } from "@/components/layout/useViewer";
import {
  ClaudeFields,
  HumanizerFields,
  OutputTypeField,
} from "@/components/generator/OptionFields";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type GeneratorSettings,
} from "@/components/generator/settings";
import { useModels } from "@/components/generator/useModels";
import { apiFetch, type ApiResult } from "@/lib/http/client";
import {
  MAX_VOICE_SAMPLE_CHARS,
  pickModel,
  type HumanizeSettings,
  type UsageStatus,
} from "@/lib/schemas/draft";
import type { UndetectableCredits } from "@/lib/undetectable/client";

const number = (n: number) => n.toLocaleString("en-US");

/**
 * Settings (FR-42, FR-43, FR-63): drafts left today, the defaults and a writing sample for
 * everyone; credits and which keys are set only for the owner (or for everyone when no
 * APP_PASSWORD is set).
 */
export function SettingsView() {
  const viewer = useViewer();
  const voiceId = useId();
  const isGuest = viewer?.role === "guest";
  const showServer = viewer !== null && (!isGuest || !viewer.authEnabled);
  const [settings, setSettings] = useState<GeneratorSettings>(DEFAULT_SETTINGS);
  // A remembered model that Claude no longer offers gives way to the default.
  const models = useModels();
  const model = models ? pickModel(settings.model, models) : settings.model;
  const [usage, setUsage] = useState<UsageStatus | null>(null);
  const [status, setStatus] = useState<SettingsStatus | null>(null);
  const [credits, setCredits] = useState<ApiResult<UndetectableCredits> | null>(null);
  const [loadingCredits, setLoadingCredits] = useState(false);

  const loadCredits = useCallback(async () => {
    setLoadingCredits(true);
    setCredits(await apiFetch<UndetectableCredits>("/api/undetectable/credits"));
    setLoadingCredits(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only saved settings
    setSettings(loadSettings());
    void apiFetch<UsageStatus>("/api/usage").then((result) => {
      if (result.ok) setUsage(result.data);
    });
  }, []);

  useEffect(() => {
    if (!showServer) return;
    void apiFetch<SettingsStatus>("/api/settings").then((result) => {
      if (result.ok) setStatus(result.data);
    });
    void apiFetch<UndetectableCredits>("/api/undetectable/credits").then(setCredits);
  }, [showServer]);

  function update(patch: Partial<GeneratorSettings>) {
    setSettings((current) => {
      // Read again so a resume picked in another tab isn't overwritten.
      const next = { ...current, resumeId: loadSettings().resumeId, ...patch };
      saveSettings(next);
      return next;
    });
  }
  const updateHumanize = (patch: Partial<HumanizeSettings>) =>
    update({ humanize: { ...settings.humanize, ...patch } });

  return (
    <div className="grid gap-6 md:grid-cols-2 md:items-start lg:gap-8">
      <div className="flex min-w-0 flex-col gap-6">
        <Card className="animate-rise [--rise-delay:40ms]">
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="flex items-center gap-2.5">
              <IconChip icon={GaugeIcon} tone="sky" />
              Drafts today
            </CardTitle>
            <CardDescription>
              {usage?.unlimited
                ? "You're logged in, so there's no daily limit. Guests share a limit per IP address."
                : "New drafts and revisions per IP address in any 24 hours. Humanizing, edits and downloads don't count."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {usage ? (
              <LimitBadge usage={usage} />
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
            {isGuest && viewer.authEnabled && (
              <p className="text-sm">
                <Link
                  href="/login?next=/settings"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  Log in
                </Link>{" "}
                with the password for unlimited drafts.
              </p>
            )}
          </CardContent>
        </Card>

        {showServer && (
          <>
            <Card className="animate-rise [--rise-delay:80ms]">
              <CardHeader>
                <CardTitle role="heading" aria-level={2} className="flex items-center gap-2.5">
                  <IconChip icon={CoinsIcon} tone="amber" />
                  Undetectable AI credits
                </CardTitle>
                <CardDescription>Used when a draft is humanized.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-3">
                <div className="flex-1 text-sm" data-testid="credits" role="status">
                  {credits === null ? (
                    <span className="text-muted-foreground">Loading…</span>
                  ) : credits.ok ? (
                    <>
                      <span className="text-3xl font-semibold tracking-tight text-foreground">
                        {number(credits.data.credits)}
                      </span>{" "}
                      credits left
                      {credits.data.baseCredits !== undefined &&
                        credits.data.boostCredits !== undefined && (
                          <span className="block text-xs text-muted-foreground">
                            {number(credits.data.baseCredits)} base +{" "}
                            {number(credits.data.boostCredits)} boost
                          </span>
                        )}
                    </>
                  ) : (
                    <span className="text-destructive">{credits.message}</span>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loadingCredits}
                  onClick={() => void loadCredits()}
                >
                  <RefreshCw aria-hidden />
                  Refresh
                </Button>
              </CardContent>
            </Card>

            <Card className="animate-rise [--rise-delay:120ms]">
              <CardHeader>
                <CardTitle role="heading" aria-level={2} className="flex items-center gap-2.5">
                  <IconChip icon={KeyRoundIcon} tone="emerald" />
                  API keys
                </CardTitle>
                <CardDescription>
                  Keys are never entered here. Set them as environment variables in Netlify under
                  Site configuration → Environment variables, then redeploy.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {status ? (
                  <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 rounded-xl bg-muted/50 px-4 py-3 text-sm">
                    <KeyRow name="ANTHROPIC_API_KEY" set={status.keys.anthropic} />
                    <KeyRow name="UNDETECTABLE_API_KEY" set={status.keys.undetectable} />
                    <dt className="font-mono text-xs leading-5">APP_PASSWORD</dt>
                    <dd>
                      {status.passwordProtected
                        ? `Set: logging in gives unlimited drafts; guests get ${status.dailyDraftLimit} a day.`
                        : `Not set: everyone uses the app as a guest, with ${status.dailyDraftLimit} drafts a day.`}
                    </dd>
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        <Card className="animate-rise min-w-0 [--rise-delay:160ms]">
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="flex items-center gap-2.5">
              <IconChip icon={SlidersHorizontalIcon} tone="indigo" />
              Defaults
            </CardTitle>
            <CardDescription>
              Saved in this browser as you change them. The Generator starts with these and
              remembers what you pick there.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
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
          </CardContent>
        </Card>

        <Card className="animate-rise min-w-0 [--rise-delay:200ms]">
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="flex items-center gap-2.5">
              <IconChip icon={PenLineIcon} tone="violet" />
              Your writing voice
            </CardTitle>
            <CardDescription>
              Optional. Paste a few sentences you wrote yourself, such as an email, and Claude
              writes new drafts in that style. It takes only the style, never facts.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5">
            <Label htmlFor={voiceId}>Writing sample</Label>
            <Textarea
              id={voiceId}
              rows={6}
              maxLength={MAX_VOICE_SAMPLE_CHARS}
              className="max-h-80 min-h-36"
              value={settings.voiceSample}
              onChange={(e) => update({ voiceSample: e.target.value })}
              aria-describedby={`${voiceId}-hint`}
            />
            <p id={`${voiceId}-hint`} className="text-xs text-muted-foreground">
              {number(settings.voiceSample.length)} / {number(MAX_VOICE_SAMPLE_CHARS)} characters.
              Saved in this browser, sent to Claude, and kept with each draft so revisions match.
              Humanizing rewrites the text, so less of your style is left then.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function KeyRow({ name, set }: { name: string; set: boolean }) {
  return (
    <>
      <dt className="font-mono text-xs leading-5">{name}</dt>
      <dd>
        <Badge variant={set ? "success" : "destructive"}>
          {set ? <CheckIcon aria-hidden /> : <XIcon aria-hidden />}
          {set ? "Set" : "Missing"}
        </Badge>
      </dd>
    </>
  );
}
