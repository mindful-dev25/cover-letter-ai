"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/http/client";
import type { ModelList, ModelOption } from "@/lib/schemas/draft";

/** The models Claude offers now, or null while they load or when Claude couldn't be asked. */
export function useModels(): ModelOption[] | null {
  const [models, setModels] = useState<ModelOption[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void apiFetch<ModelList>("/api/models").then((result) => {
      if (!cancelled && result.ok && result.data.live) setModels(result.data.models);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return models;
}
