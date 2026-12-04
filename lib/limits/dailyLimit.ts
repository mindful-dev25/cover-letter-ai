import { z } from "zod";
import { getDailyDraftLimit } from "@/lib/config";
import { ipToKey } from "@/lib/http/clientIp";
import type { UsageStatus } from "@/lib/schemas/draft";
import { getKeyValueStore, type KeyValueStore } from "@/lib/storage";

export const WINDOW_MS = 24 * 60 * 60 * 1000;
const UsageRecordSchema = z.object({ generations: z.array(z.iso.datetime()) });

/**
 * New drafts per IP in a rolling 24-hour window (FR-44 – FR-49). Each IP has one record in the
 * `usage` store holding the times of its successful generations. A slot frees up exactly 24 h
 * after it was used.
 */
export function createDailyLimit(
  store: KeyValueStore = getKeyValueStore("usage"),
  limit: number = getDailyDraftLimit(),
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
    return { limit, remaining, nextAvailableAt };
  }

  return {
    async check(ip: string, now = new Date()): Promise<UsageStatus> {
      return status(await recent(ip, now));
    },

    /** Records a successful Generate; older entries are dropped on the same write (FR-49). */
    async record(ip: string, now = new Date()): Promise<UsageStatus> {
      const generations = [...(await recent(ip, now)), now.toISOString()];
      await store.setJSON(ipToKey(ip), { generations });
      return status(generations);
    },
  };
}
