import { apiFetch } from "@/lib/http/client";
import type { Resume, ResumeCreate, ResumeUpdate } from "@/lib/schemas/resume";

export type { ApiResult } from "@/lib/http/client";

export const resumesApi = {
  list: () => apiFetch<{ resumes: Resume[] }>("/api/resumes"),
  create: (input: ResumeCreate) =>
    apiFetch<{ resume: Resume }>("/api/resumes", { method: "POST", body: JSON.stringify(input) }),
  update: (id: string, patch: ResumeUpdate) =>
    apiFetch<{ resume: Resume }>(`/api/resumes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  remove: (id: string) => apiFetch<void>(`/api/resumes/${id}`, { method: "DELETE" }),
};
