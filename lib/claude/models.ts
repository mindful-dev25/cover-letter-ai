import {
  ClaudeModelSchema,
  DEFAULT_MODEL,
  EFFORT_LEVELS,
  KNOWN_MODELS,
  pickModel,
  type ClaudeModel,
  type Draft,
  type ModelList,
} from "@/lib/schemas/draft";
import { logError } from "@/lib/log";
import { getClaudeClient } from "./client";

/** A new model shows up within the hour; after a failure the list is asked for again sooner. */
const KEEP_MS = 60 * 60_000;
const RETRY_MS = 60_000;
/** A slow list must not hold up a draft. */
const TIMEOUT_MS = 5_000;

let kept: { list: ModelList; until: number } | null = null;

/** Forgets the list. For tests. */
export function forgetModels(): void {
  kept = null;
}

/** The models the key can use that can do what the app asks of them, newest first. */
async function fetchModels(): Promise<ModelList["models"]> {
  const usable: Array<{ id: ClaudeModel; label: string; released: string }> = [];
  const options = { timeout: TIMEOUT_MS, maxRetries: 0 };
  for await (const model of getClaudeClient().models.list({ limit: 100 }, options)) {
    const { effort, structured_outputs: json } = model.capabilities ?? {};
    // Every request asks for JSON in a fixed form (CL-4) and sets the effort (CL-3).
    const fits = json?.supported && EFFORT_LEVELS.every((level) => effort?.[level]?.supported);
    if (model.lifecycle !== "active" || !fits) continue;
    usable.push({
      id: model.id,
      label: model.display_name.replace(/^Claude /, ""),
      released: model.created_at,
    });
  }
  return usable
    .sort((a, b) => b.released.localeCompare(a.released))
    .map(({ id, label }) => ({ id, label }));
}

/**
 * The Claude models to choose from (FR-13, CL-2), asked from Claude itself so that new models
 * appear without a change to the app. Falls back to a short list the app knows. Never throws.
 */
export async function listModels(now = Date.now): Promise<ModelList> {
  if (kept && now() < kept.until) return kept.list;
  try {
    const models = await fetchModels();
    if (models.length === 0) throw new Error("Claude listed no model the app can use.");
    kept = { list: { models, live: true }, until: now() + KEEP_MS };
  } catch (error) {
    logError("Listing the Claude models", error);
    // An older list is better than the built-in one.
    const list = kept?.list ?? { models: [...KNOWN_MODELS], live: false };
    kept = { list, until: now() + RETRY_MS };
  }
  return kept.list;
}

/** Whether new drafts may use this model. When Claude can't say, the request itself will tell. */
export async function isOffered(model: ClaudeModel): Promise<boolean> {
  const { models, live } = await listModels();
  return !live || models.some((m) => m.id === model);
}

/** The model a draft was written with, or another one if that is no longer offered. */
export async function modelOf(draft: Pick<Draft, "model">): Promise<ClaudeModel> {
  const { models, live } = await listModels();
  if (live) return pickModel(draft.model, models);
  return ClaudeModelSchema.safeParse(draft.model).success ? draft.model : DEFAULT_MODEL;
}
