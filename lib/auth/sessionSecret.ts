import { randomBytes } from "node:crypto";
import { getSessionSecretFromEnv } from "@/lib/config";
import { getKeyValueStore, type KeyValueStore } from "@/lib/storage";

const SECRET_KEY = "session-secret";

type StoredSecret = { secret: string; createdAt: string };

// Cached per server instance; every instance reads the same stored secret.
let cached: string | null = null;

/**
 * The key that signs session cookies. SESSION_SECRET wins when set. Otherwise a random secret is
 * generated once and saved in the `auth` store, so every serverless instance and every restart
 * uses the same one (a per-instance secret would randomly log you out on Netlify).
 */
export async function getSessionSecret(
  store: () => KeyValueStore = () => getKeyValueStore("auth"),
): Promise<string> {
  const fromEnv = getSessionSecretFromEnv();
  if (fromEnv) return fromEnv;
  if (cached) return cached;

  const kv = store();
  const existing = await kv.getJSON<StoredSecret>(SECRET_KEY);
  if (existing?.secret) return (cached = existing.secret);

  const generated: StoredSecret = {
    secret: randomBytes(32).toString("base64url"),
    createdAt: new Date().toISOString(),
  };
  // If two instances race, only the first write wins and both use the stored value.
  await kv.setJSONIfAbsent(SECRET_KEY, generated);
  const stored = await kv.getJSON<StoredSecret>(SECRET_KEY);
  if (!stored?.secret) throw new Error("Could not save the generated session secret.");
  return (cached = stored.secret);
}

/** Tests only: forget the cached secret. */
export function resetSessionSecretCache(): void {
  cached = null;
}
