import {
  ClaudeModelSchema,
  EFFORT_LEVELS,
  KNOWN_MODELS,
  modelFamily,
  pickModel,
  type ClaudeModel,
  type Draft,
  type ModelOption,
} from "@/lib/schemas/draft";
import type { Viewer } from "@/lib/auth/viewer";
import { logError } from "@/lib/log";
import { getClaudeClient } from "./client";

/** A new model shows up within the hour; after a failure the list is asked for again sooner. */
const KEEP_MS = 60 * 60_000;
const RETRY_MS = 60_000;
/** A slow list must not hold up a draft. */
const TIMEOUT_MS = 5_000;

/** `live` is false when Claude could never be asked and these are the app's own few. */
type Usable = { models: readonly ModelOption[]; live: boolean };
let kept: (Usable & { until: number }) | null = null;

/** Forgets the list. For tests. */
export function forgetModels(): void {
  kept = null;
}

/** The models the key can use that can do what the app asks of them, newest first. */
async function fetchModels(): Promise<ModelOption[]> {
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

/** Every model the app can use, asked from Claude itself. Never throws. */
async function usableModels(now: () => number): Promise<Usable> {
  if (kept && now() < kept.until) return kept;
  try {
    const models = await fetchModels();
    if (models.length === 0) throw new Error("Claude listed no model the app can use.");
    kept = { models, live: true, until: now() + KEEP_MS };
  } catch (error) {
    logError("Listing the Claude models", error);
    // An older list is better than the built-in one.
    kept = { models: KNOWN_MODELS, live: false, ...kept, until: now() + RETRY_MS };
  }
  return kept;
}

/**
 * Guests' drafts are paid from the owner's key, so they get only these families: not Fable, and
 * not a new family before someone has looked at its price.
 */
const GUEST_FAMILIES: readonly string[] = ["opus", "sonnet", "haiku"];
const mayUse = (viewer: Viewer, id: string) =>
  viewer.kind === "owner" || GUEST_FAMILIES.includes(modelFamily(id));

/**
 * The Claude models to choose from (FR-13, CL-2): the newest of each family the viewer may use,
 * newest first. New models appear without a change to the app.
 */
export async function listModels(viewer: Viewer, now = Date.now): Promise<ModelOption[]> {
  const { models } = await usableModels(now);
  const families = new Set<string>();
  return models.filter(({ id }) => {
    const family = modelFamily(id);
    if (!mayUse(viewer, id) || families.has(family)) return false;
    families.add(family);
    return true;
  });
}

/**
 * Whether the viewer's drafts may use this model. That includes older ones than the dropdown
 * has: saved drafts keep theirs, and a page may have been open since before a newer one came.
 * When Claude can't say whether it still has the model, the request itself will tell.
 */
export async function isOffered(viewer: Viewer, model: string): Promise<boolean> {
  if (!mayUse(viewer, model) || !ClaudeModelSchema.safeParse(model).success) return false;
  const { models, live } = await usableModels(Date.now);
  return !live || models.some((m) => m.id === model);
}

/** The model a draft was written with, or else the one that replaced it. */
export async function modelOf(viewer: Viewer, draft: Pick<Draft, "model">): Promise<ClaudeModel> {
  if (await isOffered(viewer, draft.model)) return draft.model;
  return pickModel(draft.model, await listModels(viewer));
}
