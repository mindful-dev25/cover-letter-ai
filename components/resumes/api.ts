import type { Resume, ResumeCreate, ResumeUpdate } from "@/lib/schemas/resume";

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; message: string; fieldErrors?: Record<string, string> };

async function call<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const response = await fetch(url, {
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
    if (response.status === 204) return { ok: true, data: undefined as T };
    const body = await response.json().catch(() => null);
    if (response.ok) return { ok: true, data: body as T };
    // Session expired: reloading lets the proxy send us to the login page and back.
    if (response.status === 401) window.location.reload();
    return {
      ok: false,
      message: body?.message ?? `Something went wrong (HTTP ${response.status}).`,
      fieldErrors: body?.fieldErrors,
    };
  } catch {
    return { ok: false, message: "Could not reach the server. Check your connection." };
  }
}

export const resumesApi = {
  list: () => call<{ resumes: Resume[] }>("/api/resumes"),
  create: (input: ResumeCreate) =>
    call<{ resume: Resume }>("/api/resumes", { method: "POST", body: JSON.stringify(input) }),
  update: (id: string, patch: ResumeUpdate) =>
    call<{ resume: Resume }>(`/api/resumes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  remove: (id: string) => call<void>(`/api/resumes/${id}`, { method: "DELETE" }),
};
