"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SettingsStatus } from "@/app/api/settings/route";
import { LimitBadge } from "@/components/generator/LimitBadge";
import { HumanizerFields, ModelField, OutputTypeField } from "@/components/generator/OptionFields";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type GeneratorSettings,
} from "@/components/generator/settings";
import { apiFetch, type ApiResult } from "@/lib/http/client";
import type { HumanizeSettings, UsageStatus } from "@/lib/schemas/draft";
import type { UndetectableCredits } from "@/lib/undetectable/client";

const number = (n: number) => n.toLocaleString("en-US");

/** Settings (FR-42, FR-43): credits, drafts left today, defaults, and which keys are set. */
export function SettingsView() {
  const [settings, setSettings] = useState<GeneratorSettings>(DEFAULT_SETTINGS);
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
    void (async () => {
      const [usageResult, statusResult] = await Promise.all([
        apiFetch<UsageStatus>("/api/usage"),
        apiFetch<SettingsStatus>("/api/settings"),
      ]);
      if (usageResult.ok) setUsage(usageResult.data);
      if (statusResult.ok) setStatus(statusResult.data);
    })();
    void loadCredits();
  }, [loadCredits]);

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
    <div className="grid gap-6 md:grid-cols-2 md:items-start">
      <div className="flex min-w-0 flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Drafts today
            </CardTitle>
            <CardDescription>
              New drafts per IP address in any 24 hours. Revisions, humanizing, edits and downloads
              don&apos;t count.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {usage ? (
              <LimitBadge usage={usage} />
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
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
                  <span className="text-lg font-semibold">{number(credits.data.credits)}</span>{" "}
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

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              API keys
            </CardTitle>
            <CardDescription>
              Keys are never entered here. Set them as environment variables in Netlify under Site
              configuration → Environment variables, then redeploy.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {status ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <KeyRow name="ANTHROPIC_API_KEY" set={status.keys.anthropic} />
                <KeyRow name="UNDETECTABLE_API_KEY" set={status.keys.undetectable} />
                <dt className="font-mono text-xs leading-5">APP_PASSWORD</dt>
                <dd>
                  {status.passwordProtected
                    ? "Set: the app asks for a password."
                    : "Not set: anyone who opens the app can use it."}
                </dd>
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Defaults
          </CardTitle>
          <CardDescription>
            Saved in this browser as you change them. The Generator starts with these and remembers
            what you pick there.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <OutputTypeField
            value={settings.outputType}
            onChange={(outputType) => update({ outputType })}
          />
          <ModelField value={settings.model} onChange={(model) => update({ model })} />
          <HumanizerFields value={settings.humanize} onChange={updateHumanize} />
        </CardContent>
      </Card>
    </div>
  );
}

function KeyRow({ name, set }: { name: string; set: boolean }) {
  return (
    <>
      <dt className="font-mono text-xs leading-5">{name}</dt>
      <dd className={set ? undefined : "text-destructive"}>{set ? "Set" : "Missing"}</dd>
    </>
  );
}
