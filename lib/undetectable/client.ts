import { z } from "zod";
import { getUndetectableApiKey, getUndetectableBaseUrl } from "@/lib/config";
import { errorFromResponse, UndetectableError } from "./errors";
import type { SubmitRequest } from "./options";

/** One HTTP call to Undetectable; each stays well inside Netlify's 60 s function limit. */
export const REQUEST_TIMEOUT_MS = 20_000;

const SubmitResponseSchema = z.object({ id: z.string().min(1) });
const DocumentResponseSchema = z.object({
  id: z.string().optional(),
  // Missing, null or empty while Undetectable is still working (FR-23).
  output: z.string().nullish(),
});
const CreditsResponseSchema = z.object({
  credits: z.coerce.number(),
  baseCredits: z.coerce.number().optional(),
  boostCredits: z.coerce.number().optional(),
});
export type UndetectableCredits = z.infer<typeof CreditsResponseSchema>;

type ClientOptions = {
  apiKey: string;
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
};

/**
 * Undetectable AI Humanization API (FR-21 – FR-23, FR-27): `POST /submit`, `POST /document`,
 * `GET /check-user-credits`, authenticated with the `apikey` header.
 */
export function createUndetectableClient({
  apiKey,
  baseUrl,
  fetch = globalThis.fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
}: ClientOptions) {
  async function call<T>(path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          apikey: apiKey,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const name = (error as { name?: string } | null)?.name;
      if (name === "TimeoutError" || name === "AbortError") {
        throw new UndetectableError("timeout");
      }
      throw new UndetectableError("connection");
    }

    const text = await response.text().catch(() => "");
    if (!response.ok) {
      const error = errorFromResponse(response.status, text);
      if (error.code === "bad_request") {
        console.error(`Undetectable AI error ${response.status} on ${path}.`);
      }
      throw error;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new UndetectableError("invalid_response");
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      // Some errors arrive as 200 with a message instead of the expected fields.
      const error = errorFromResponse(400, text);
      throw error.code === "no_credits" ? error : new UndetectableError("invalid_response");
    }
    return parsed.data;
  }

  return {
    /** Starts humanizing; the result is fetched later with `getDocument`. */
    async submit(request: SubmitRequest): Promise<{ id: string }> {
      const { id } = await call("/submit", SubmitResponseSchema, request);
      return { id };
    },

    /** The humanized text, or null while Undetectable is still working. */
    async getDocument(id: string): Promise<{ output: string | null }> {
      const document = await call("/document", DocumentResponseSchema, { id });
      return { output: document.output?.trim() ? document.output : null };
    },

    getCredits(): Promise<UndetectableCredits> {
      return call("/check-user-credits", CreditsResponseSchema);
    },
  };
}
export type UndetectableClient = ReturnType<typeof createUndetectableClient>;

/** The client for the configured account. Throws `not_configured` without a key. */
export function getUndetectableClient(): UndetectableClient {
  const apiKey = getUndetectableApiKey();
  if (!apiKey) throw new UndetectableError("not_configured");
  return createUndetectableClient({ apiKey, baseUrl: getUndetectableBaseUrl() });
}
