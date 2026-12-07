"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import {
  CLAUDE_MODELS,
  HUMANIZER_MODELS,
  HUMANIZER_STRENGTHS,
  OUTPUT_TYPE_LABELS,
  OUTPUT_TYPES,
  READABILITY_LEVELS,
  type ClaudeModel,
  type HumanizeSettings,
  type OutputType,
} from "@/lib/schemas/draft";
import { NativeSelect } from "./NativeSelect";

/** Output type radio (FR-13 item 3). Shared by the Generator and Settings. */
export function OutputTypeField({
  value,
  onChange,
}: {
  value: OutputType;
  onChange: (value: OutputType) => void;
}) {
  const id = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">Output type</legend>
      <RadioGroup
        value={value}
        onValueChange={(v) => onChange(v as OutputType)}
        className="flex gap-6"
      >
        {OUTPUT_TYPES.map((type) => (
          <div key={type} className="flex items-center gap-2">
            <RadioGroupItem value={type} id={`${id}-${type}`} />
            <Label htmlFor={`${id}-${type}`}>{OUTPUT_TYPE_LABELS[type]}</Label>
          </div>
        ))}
      </RadioGroup>
    </fieldset>
  );
}

/** Claude model dropdown (FR-13 item 4). */
export function ModelField({
  value,
  onChange,
}: {
  value: ClaudeModel;
  onChange: (value: ClaudeModel) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Claude model</Label>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value as ClaudeModel)}>
        {CLAUDE_MODELS.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

/** The humanizer switch and, when on, its three options (FR-13 item 5). */
export function HumanizerFields({
  value,
  onChange,
}: {
  value: HumanizeSettings;
  onChange: (patch: Partial<HumanizeSettings>) => void;
}) {
  const id = useId();
  const select = <K extends "readability" | "strength" | "model">(
    key: K,
    label: string,
    options: readonly HumanizeSettings[K][],
  ) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
      <NativeSelect
        id={`${id}-${key}`}
        value={value[key]}
        onChange={(e) => onChange({ [key]: e.target.value } as Partial<HumanizeSettings>)}
      >
        {options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </NativeSelect>
    </div>
  );

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`${id}-enabled`}>Humanize with Undetectable AI</Label>
        <Switch
          id={`${id}-enabled`}
          checked={value.enabled}
          onCheckedChange={(enabled) => onChange({ enabled })}
        />
      </div>
      {value.enabled && (
        <>
          <p className="text-xs text-muted-foreground">
            Only the 2–3 sentence body is sent; the greeting, link and sign-off stay as they are.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {select("readability", "Readability", READABILITY_LEVELS)}
            {select("strength", "Strength", HUMANIZER_STRENGTHS)}
            {select("model", "Humanizer model", HUMANIZER_MODELS)}
          </div>
        </>
      )}
    </div>
  );
}
