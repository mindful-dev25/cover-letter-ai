/** Every API error response has this shape (plan.md Phase 8, NFR-6). */
export type ApiError = { error: string; message: string } & Record<string, unknown>;

export function jsonError(
  status: number,
  error: string,
  message: string,
  extra: Record<string, unknown> = {},
  init: ResponseInit = {},
): Response {
  const body: ApiError = { error, message, ...extra };
  return Response.json(body, { ...init, status });
}
