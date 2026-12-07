import {
  getAnthropicApiKey,
  getDailyDraftLimit,
  getUndetectableApiKey,
  isAuthEnabled,
} from "@/lib/config";
import { requireAuth } from "@/lib/http/route";
import { withErrors } from "@/lib/http/handler";

export type SettingsStatus = {
  /** Whether each key is set. The keys themselves never leave the server (FR-43). */
  keys: { anthropic: boolean; undetectable: boolean };
  passwordProtected: boolean;
  dailyDraftLimit: number;
};

/** GET /api/settings — what the Settings page shows about the server's configuration (FR-42). */
export const GET = withErrors(async (request: Request) => {
  const denied = await requireAuth(request);
  if (denied) return denied;
  const status: SettingsStatus = {
    keys: {
      anthropic: getAnthropicApiKey() !== null,
      undetectable: getUndetectableApiKey() !== null,
    },
    passwordProtected: isAuthEnabled(),
    dailyDraftLimit: getDailyDraftLimit(),
  };
  return Response.json(status);
});
