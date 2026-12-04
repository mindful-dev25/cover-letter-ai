// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import {
  createLoginRateLimiter,
  LOGIN_WINDOW_MS,
  MAX_FAILED_LOGINS,
} from "@/lib/auth/loginRateLimit";
import { createMemoryStore, resetMemoryStores } from "@/lib/storage/memoryStore";

const t0 = new Date("2026-12-04T10:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

describe("login rate limit", () => {
  let limiter: ReturnType<typeof createLoginRateLimiter>;
  beforeEach(() => {
    resetMemoryStores();
    limiter = createLoginRateLimiter(createMemoryStore("auth"));
  });

  it("allows 5 failures, then blocks", async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      expect(await limiter.check("1.1.1.1", at(i * 1000))).toEqual({ allowed: true });
      expect(await limiter.recordFailure("1.1.1.1", at(i * 1000))).toBe(MAX_FAILED_LOGINS - i - 1);
    }
    const blocked = await limiter.check("1.1.1.1", at(10_000));
    expect(blocked.allowed).toBe(false);
  });

  it("unblocks when the oldest failure leaves the 15-minute window", async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await limiter.recordFailure("ip", at(i * 60_000));
    const blocked = await limiter.check("ip", at(5 * 60_000));
    expect(blocked).toEqual({ allowed: false, retryAfterSeconds: 10 * 60 });
    expect((await limiter.check("ip", at(LOGIN_WINDOW_MS - 1))).allowed).toBe(false);
    expect((await limiter.check("ip", at(LOGIN_WINDOW_MS))).allowed).toBe(true);
  });

  it("tracks IPs separately", async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await limiter.recordFailure("a", t0);
    expect((await limiter.check("a", t0)).allowed).toBe(false);
    expect((await limiter.check("b", t0)).allowed).toBe(true);
  });

  it("clears failures after a successful login", async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await limiter.recordFailure("a", t0);
    await limiter.clear("a");
    expect((await limiter.check("a", t0)).allowed).toBe(true);
  });
});
