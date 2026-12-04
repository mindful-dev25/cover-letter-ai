import { ipToKey } from "@/lib/http/clientIp";
import { getKeyValueStore, type KeyValueStore } from "@/lib/storage";

/** FR-4: at most 5 failed logins per 15 minutes per IP. */
export const MAX_FAILED_LOGINS = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

type FailureRecord = { failures: string[] };

export type LoginCheck = { allowed: true } | { allowed: false; retryAfterSeconds: number };

const keyFor = (ip: string) => `login:${ipToKey(ip)}`;

function recentFailures(record: FailureRecord | null, now: Date): number[] {
  const cutoff = now.getTime() - LOGIN_WINDOW_MS;
  return (record?.failures ?? []).map((t) => Date.parse(t)).filter((t) => t > cutoff);
}

export function createLoginRateLimiter(store: KeyValueStore = getKeyValueStore("auth")) {
  return {
    /** Whether this IP may try to log in now. */
    async check(ip: string, now = new Date()): Promise<LoginCheck> {
      const failures = recentFailures(await store.getJSON<FailureRecord>(keyFor(ip)), now);
      if (failures.length < MAX_FAILED_LOGINS) return { allowed: true };
      // Blocked until the oldest failure in the window leaves it.
      const oldest = Math.min(...failures);
      const retryAfterMs = oldest + LOGIN_WINDOW_MS - now.getTime();
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    },

    /** Records a failed attempt and returns how many attempts are left in the window. */
    async recordFailure(ip: string, now = new Date()): Promise<number> {
      const key = keyFor(ip);
      const failures = recentFailures(await store.getJSON<FailureRecord>(key), now);
      failures.push(now.getTime());
      await store.setJSON(key, {
        failures: failures.map((t) => new Date(t).toISOString()),
      } satisfies FailureRecord);
      return Math.max(0, MAX_FAILED_LOGINS - failures.length);
    },

    /** Clears the failures after a successful login. */
    async clear(ip: string): Promise<void> {
      await store.delete(keyFor(ip));
    },
  };
}
