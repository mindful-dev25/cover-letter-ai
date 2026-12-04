import Anthropic from "@anthropic-ai/sdk";
import { getAnthropicApiKey, getClaudeApiBaseUrl } from "@/lib/config";
import { ClaudeError } from "./errors";

let cached: { key: string; baseURL: string; client: Anthropic } | null = null;

/** One SDK client per key and address (CL-1). Server only. */
export function getClaudeClient(): Anthropic {
  const key = getAnthropicApiKey();
  if (!key) {
    throw new ClaudeError(
      "not_configured",
      "The Claude API key is not set. Add ANTHROPIC_API_KEY to the environment.",
    );
  }
  const baseURL = getClaudeApiBaseUrl();
  if (cached?.key !== key || cached.baseURL !== baseURL) {
    // baseURL is passed explicitly so a stray ANTHROPIC_BASE_URL is never used.
    cached = { key, baseURL, client: new Anthropic({ apiKey: key, baseURL, maxRetries: 1 }) };
  }
  return cached.client;
}
