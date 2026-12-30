"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/http/client";
import {
  KNOWN_MODELS,
  pickModel,
  type ClaudeModel,
  type ModelList,
  type ModelOption,
} from "@/lib/schemas/draft";

/**
 * The models to choose from, and the one to use: the remembered one, or what replaced it. Until
 * the list has loaded these are the few the app knows, so a model picked while logged in never
 * shows to a guest in the same browser.
 */
export function useModels(remembered: ClaudeModel): {
  models: readonly ModelOption[];
  model: ClaudeModel;
} {
  const [models, setModels] = useState<readonly ModelOption[]>(KNOWN_MODELS);
  useEffect(() => {
    let cancelled = false;
    void apiFetch<ModelList>("/api/models").then((result) => {
      if (!cancelled && result.ok) setModels(result.data.models);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return { models, model: pickModel(remembered, models) };
}
