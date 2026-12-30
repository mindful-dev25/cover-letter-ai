import { z } from "@/lib/schemas/zod";
import {
  CLAUDE_MODELS,
  DEFAULT_HUMANIZE,
  DEFAULT_MODEL,
  HumanizeSettingsSchema,
  MAX_VOICE_SAMPLE_CHARS,
  OUTPUT_TYPES,
  type ClaudeModel,
  type HumanizeSettings,
  type OutputType,
} from "@/lib/schemas/draft";

/** Generator choices remembered in the browser (FR-14). */
export type GeneratorSettings = {
  outputType: OutputType;
  model: ClaudeModel;
  humanize: HumanizeSettings;
  resumeId: string | null;
  /** Something the applicant wrote, for Claude to match their style (FR-63); "" for none. */
  voiceSample: string;
};

export const DEFAULT_SETTINGS: GeneratorSettings = {
  outputType: "cover_letter",
  model: DEFAULT_MODEL,
  humanize: DEFAULT_HUMANIZE,
  resumeId: null,
  voiceSample: "",
};

const STORAGE_KEY = "cover-letter-ai:generator";
const modelIds = CLAUDE_MODELS.map((m) => m.id) as [ClaudeModel, ...ClaudeModel[]];

// Each field is checked on its own, so one stale value doesn't reset the rest.
const StoredSchema = z.object({
  outputType: z.enum(OUTPUT_TYPES).catch(DEFAULT_SETTINGS.outputType),
  model: z.enum(modelIds).catch(DEFAULT_SETTINGS.model),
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
