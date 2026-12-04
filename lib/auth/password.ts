import { createHash, timingSafeEqual } from "node:crypto";
import { getAppPassword } from "@/lib/config";

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest();

/**
 * Compares against APP_PASSWORD in constant time (both sides hashed to equal length first).
 * Always false when no password is set: login is turned off then, so nothing to check.
 */
export function verifyPassword(input: string): boolean {
  const password = getAppPassword();
  if (password === null) return false;
  return timingSafeEqual(sha256(input), sha256(password));
}
