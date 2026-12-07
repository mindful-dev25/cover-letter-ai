// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAllowance, createDailyLimit, WINDOW_MS } from "@/lib/limits/dailyLimit";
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
      unlimited: false,
      limit: 3,
      remaining: 3,
      nextAvailableAt: null,
    });
    await limit.record("1.2.3.4", t0);
    await limit.record("1.2.3.4", at(10 * MIN));
    const full = await limit.record("1.2.3.4", at(20 * MIN));
    expect(full).toEqual({
      unlimited: false,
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

describe("createAllowance (guests limited, owner unlimited)", () => {
  const store = () => createDailyLimit(createMemoryStore("usage"), 2);
  beforeEach(() => resetMemoryStores());

  it("never limits or records the owner", async () => {
    const owner = createAllowance({ kind: "owner" }, "1.2.3.4", store);
    for (let i = 0; i < 5; i++) expect((await owner.record()).unlimited).toBe(true);
    expect(await owner.refuseIfUsedUp()).toBeNull();
    expect((await store().check("1.2.3.4")).remaining).toBe(2);
  });

  it("refuses a guest with a 429 once the limit is used", async () => {
    vi.stubEnv("APP_PASSWORD", "pw");
    const visitor = createAllowance({ kind: "guest", id: "g" }, "1.2.3.4", store);
    expect(await visitor.refuseIfUsedUp()).toBeNull();
    await visitor.record();
    await visitor.record();
    const refused = await visitor.refuseIfUsedUp();
    expect(refused?.status).toBe(429);
    expect(Number(refused?.headers.get("Retry-After"))).toBeGreaterThan(0);
    const body = await refused!.json();
    expect(body).toMatchObject({ error: "daily_limit_reached", limit: 2, remaining: 0 });
    expect(body.message).toContain("Log in with the password");
    vi.unstubAllEnvs();
  });

  it("doesn't suggest logging in when there is no password", async () => {
    vi.stubEnv("APP_PASSWORD", "");
    const visitor = createAllowance({ kind: "guest", id: "g" }, "5.6.7.8", store);
    await visitor.record();
    await visitor.record();
    expect((await (await visitor.refuseIfUsedUp())!.json()).message).not.toContain("Log in");
    vi.unstubAllEnvs();
  });
});
