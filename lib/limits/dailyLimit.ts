import { z } from "zod";
import { ipToKey } from "@/lib/http/clientIp";
import type { Viewer } from "@/lib/auth/viewer";
import { getDailyDraftLimit as getLimit, isAuthEnabled } from "@/lib/config";
import { jsonError } from "@/lib/http/errors";
import { UNLIMITED_USAGE, type UsageStatus } from "@/lib/schemas/draft";
import { getKeyValueStore, type KeyValueStore } from "@/lib/storage";

export const WINDOW_MS = 24 * 60 * 60 * 1000;
const UsageRecordSchema = z.object({ generations: z.array(z.iso.datetime()) });

/**
 * Guests' new drafts and revisions per IP in a rolling 24-hour window (FR-44 – FR-49). Each IP
 * has one record in the `usage` store holding the times of its successful uses. A use frees up
 * exactly 24 h after it was made.
 */
export function createDailyLimit(
  store: KeyValueStore = getKeyValueStore("usage"),
  limit: number = getLimit(),
) {
  async function recent(ip: string, now: Date): Promise<string[]> {
    const parsed = UsageRecordSchema.safeParse(await store.getJSON(ipToKey(ip)));
    if (!parsed.success) return [];
    const cutoff = now.getTime() - WINDOW_MS;
    return parsed.data.generations.filter((t) => Date.parse(t) > cutoff).sort();
  }

  function status(generations: string[]): UsageStatus {
    const remaining = Math.max(0, limit - generations.length);
    // When full, the oldest use within the window is the first to expire.
    const oldest = generations[generations.length - limit];
    const nextAvailableAt =
      remaining === 0 && oldest ? new Date(Date.parse(oldest) + WINDOW_MS).toISOString() : null;
    return { unlimited: false, limit, remaining, nextAvailableAt };
  }

  return {
    async check(ip: string, now = new Date()): Promise<UsageStatus> {
      return status(await recent(ip, now));
    },

    /** Records a successful draft or revision; older entries are dropped on the same write (FR-49). */
    async record(ip: string, now = new Date()): Promise<UsageStatus> {
      const generations = [...(await recent(ip, now)), now.toISOString()];
      await store.setJSON(ipToKey(ip), { generations });
      return status(generations);
    },
  };
}

/**
 * The daily allowance of one viewer at one IP: a guest's limit, or no limit for the owner.
 * Generate and revise check it before calling Claude and record a use only after success.
 */
export function createAllowance(viewer: Viewer, ip: string, limit = createDailyLimit) {
  const guestLimit = viewer.kind === "guest" ? limit() : null;
  const check = async (): Promise<UsageStatus> =>
    guestLimit ? guestLimit.check(ip) : UNLIMITED_USAGE;
  const record = async (): Promise<UsageStatus> =>
    guestLimit ? guestLimit.record(ip) : UNLIMITED_USAGE;

  /** A 429 answer when a guest has used everything today, before any Claude call (FR-47). */
  async function refuseIfUsedUp(): Promise<Response | null> {
    const usage = await check();
    if (usage.unlimited || usage.remaining > 0) return null;
    const retryAfter = usage.nextAvailableAt
      ? Math.max(1, Math.ceil((Date.parse(usage.nextAvailableAt) - Date.now()) / 1000))
      : undefined;
    const login = isAuthEnabled() ? " Log in with the password for unlimited drafts." : "";
    return jsonError(
      429,
      "daily_limit_reached",
      `You've used all ${usage.limit} drafts and revisions for today.${login}`,
      { ...usage },
      retryAfter ? { headers: { "Retry-After": String(retryAfter) } } : {},
    );
  }

  return { check, record, refuseIfUsedUp };
}
