import { z } from "@/lib/schemas/zod";
import {
  ClaudeModelSchema,
  DEFAULT_EFFORT,
  DEFAULT_HUMANIZE,
  DEFAULT_MODEL,
  EFFORT_LEVELS,
  HumanizeSettingsSchema,
  MAX_VOICE_SAMPLE_CHARS,
  OUTPUT_TYPES,
  type ClaudeModel,
  type Effort,
  type HumanizeSettings,
  type OutputType,
} from "@/lib/schemas/draft";

/** Generator choices remembered in the browser (FR-14). */
export type GeneratorSettings = {
  outputType: OutputType;
  model: ClaudeModel;
  effort: Effort;
  humanize: HumanizeSettings;
  resumeId: string | null;
  /** Something the applicant wrote, for Claude to match their style (FR-63); "" for none. */
  voiceSample: string;
};

export const DEFAULT_SETTINGS: GeneratorSettings = {
  outputType: "cover_letter",
  model: DEFAULT_MODEL,
  effort: DEFAULT_EFFORT,
  humanize: DEFAULT_HUMANIZE,
  resumeId: null,
  voiceSample: "",
};

const STORAGE_KEY = "cover-letter-ai:generator";

// Each field is checked on its own, so one stale value doesn't reset the rest.
const StoredSchema = z.object({
  outputType: z.enum(OUTPUT_TYPES).catch(DEFAULT_SETTINGS.outputType),
  model: ClaudeModelSchema.catch(DEFAULT_SETTINGS.model),
  effort: z.enum(EFFORT_LEVELS).catch(DEFAULT_SETTINGS.effort),
  // The switch and the mode (model) are remembered; readability and strength are always the
  // app's defaults, even when an older version saved others.
  humanize: HumanizeSettingsSchema.transform((h) => ({
    ...DEFAULT_HUMANIZE,
    enabled: h.enabled,
    model: h.model,
  })).catch(DEFAULT_SETTINGS.humanize),
  resumeId: z.string().nullable().catch(null),
  voiceSample: z.string().max(MAX_VOICE_SAMPLE_CHARS).catch(""),
});

export function loadSettings(): GeneratorSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return StoredSchema.parse({ ...DEFAULT_SETTINGS, ...JSON.parse(raw) });
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: GeneratorSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or storage full: remembering settings is a convenience only.
  }
}
