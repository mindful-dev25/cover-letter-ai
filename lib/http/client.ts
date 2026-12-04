/** Browser-side JSON fetch with the app's error shape (`{ error, message, ... }`). */
export type ApiFailure = {
  ok: false;
  status: number;
  error: string;
  message: string;
  fieldErrors?: Record<string, string>;
  /** The full error body, for extra fields such as `nextAvailableAt`. */
  body: Record<string, unknown>;
};
export type ApiResult<T> = { ok: true; data: T } | ApiFailure;

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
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
      status: response.status,
      error: typeof body?.error === "string" ? body.error : "http_error",
      message: body?.message ?? `Something went wrong (HTTP ${response.status}).`,
      fieldErrors: body?.fieldErrors,
      body: body ?? {},
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "network",
      message: "Could not reach the server. Check your connection.",
      body: {},
    };
  }
}

export const postJson = <T>(url: string, data: unknown) =>
  apiFetch<T>(url, { method: "POST", body: JSON.stringify(data) });
