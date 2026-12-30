"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import {
  EFFORT_LABELS,
  EFFORT_LEVELS,
  HUMANIZER_MODES,
  KNOWN_MODELS,
  modelLabel,
  OUTPUT_TYPE_LABELS,
  OUTPUT_TYPES,
  type ClaudeModel,
  type Effort,
  type HumanizeSettings,
  type ModelOption,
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

/** Claude model and effort dropdowns (FR-13 item 4). */
export function ClaudeFields({
  model,
  effort,
  models,
  onChange,
}: {
  model: ClaudeModel;
  effort: Effort;
  /** What Claude offers now; null while that isn't known. */
  models: readonly ModelOption[] | null;
  onChange: (patch: { model?: ClaudeModel; effort?: Effort }) => void;
}) {
  const id = useId();
  const known = models ?? KNOWN_MODELS;
  // Until the list has loaded, a remembered model may be newer than the ones the app knows.
  const options = known.some((m) => m.id === model)
    ? known
    : [{ id: model, label: modelLabel(model) }, ...known];
  return (
    <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${id}-model`}>Claude model</Label>
        <NativeSelect
          id={`${id}-model`}
          value={model}
          onChange={(e) => onChange({ model: e.target.value })}
        >
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${id}-effort`}>Effort</Label>
        <NativeSelect
          id={`${id}-effort`}
          value={effort}
          onChange={(e) => onChange({ effort: e.target.value as Effort })}
        >
          {EFFORT_LEVELS.map((level) => (
            <option key={level} value={level}>
              {EFFORT_LABELS[level]}
            </option>
          ))}
        </NativeSelect>
      </div>
    </div>
  );
}

/**
 * The humanizer switch and, when it's on, its mode (FR-13): Basic, Stealth or Undetectable, as
 * on undetectable.ai. Readability and strength aren't offered; drafts use their defaults.
 */
export function HumanizerFields({
  value,
  onChange,
}: {
  value: HumanizeSettings;
  onChange: (patch: Partial<HumanizeSettings>) => void;
}) {
  const id = useId();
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
        <fieldset>
          <legend className="sr-only">Humanizer mode</legend>
          <RadioGroup
            value={value.model}
            onValueChange={(model) => onChange({ model: model as HumanizeSettings["model"] })}
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            {HUMANIZER_MODES.map((mode) => (
              <Label
                key={mode.model}
                htmlFor={`${id}-${mode.model}`}
                className="flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 font-normal transition-colors hover:bg-accent has-data-checked:border-primary has-data-checked:bg-primary/5"
              >
                <RadioGroupItem
                  value={mode.model}
                  id={`${id}-${mode.model}`}
                  aria-describedby={`${id}-${mode.model}-hint`}
                  className="mt-0.5"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{mode.label}</span>
                  <span id={`${id}-${mode.model}-hint`} className="text-xs text-muted-foreground">
                    {mode.hint}
                  </span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </fieldset>
      )}
    </div>
  );
}
