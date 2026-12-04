// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createDailyLimit, WINDOW_MS } from "@/lib/limits/dailyLimit";
import { createMemoryStore, resetMemoryStores } from "@/lib/storage/memoryStore";

const t0 = new Date("2026-12-04T10:00:00.000Z");
const at = (ms: number) => new Date(t0.getTime() + ms);
const MIN = 60_000;

describe("daily draft limit (FR-44 – FR-49)", () => {
  let limit: ReturnType<typeof createDailyLimit>;
  beforeEach(() => {
    resetMemoryStores();
    limit = createDailyLimit(createMemoryStore("usage"), 3);
  });

  it("allows 3 drafts, then reports when the next one frees up", async () => {
    expect(await limit.check("1.2.3.4", t0)).toEqual({
      limit: 3,
      remaining: 3,
      nextAvailableAt: null,
    });
    await limit.record("1.2.3.4", t0);
    await limit.record("1.2.3.4", at(10 * MIN));
    const full = await limit.record("1.2.3.4", at(20 * MIN));
    expect(full).toEqual({
      limit: 3,
      remaining: 0,
      nextAvailableAt: at(WINDOW_MS).toISOString(),
    });
  });

  it("frees a slot exactly 24 hours after it was used", async () => {
    for (const offset of [0, 10 * MIN, 20 * MIN]) await limit.record("1.2.3.4", at(offset));
    expect((await limit.check("1.2.3.4", at(WINDOW_MS - 1))).remaining).toBe(0);
    expect((await limit.check("1.2.3.4", at(WINDOW_MS))).remaining).toBe(1);
    // After using the freed slot, the next one is 24 h after the second use.
    const status = await limit.record("1.2.3.4", at(WINDOW_MS));
    expect(status.nextAvailableAt).toBe(at(WINDOW_MS + 10 * MIN).toISOString());
  });

  it("keeps IPs apart, including IPv6 and 'unknown'", async () => {
    for (let i = 0; i < 3; i++) await limit.record("2001:db8::1", t0);
    expect((await limit.check("2001:db8::1", t0)).remaining).toBe(0);
    expect((await limit.check("2001:db8::2", t0)).remaining).toBe(3);
    await limit.record("unknown", t0);
    expect((await limit.check("unknown", t0)).remaining).toBe(2);
  });

  it("drops entries older than 24 hours when writing", async () => {
    const store = createMemoryStore("usage");
    await limit.record("9.9.9.9", t0);
    await limit.record("9.9.9.9", at(WINDOW_MS + MIN));
    expect(await store.getJSON("9.9.9.9")).toEqual({
      generations: [at(WINDOW_MS + MIN).toISOString()],
    });
  });
});
