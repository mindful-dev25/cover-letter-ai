// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { verifyPassword } from "@/lib/auth/password";

afterEach(() => vi.unstubAllEnvs());

it("accepts only the exact password", () => {
  vi.stubEnv("APP_PASSWORD", "correct horse");
  expect(verifyPassword("correct horse")).toBe(true);
  expect(verifyPassword("correct horse ")).toBe(false);
  expect(verifyPassword("Correct horse")).toBe(false);
  expect(verifyPassword("")).toBe(false);
});

it("never matches when no APP_PASSWORD is set (login is off then)", () => {
  vi.stubEnv("APP_PASSWORD", undefined);
  expect(verifyPassword("")).toBe(false);
  expect(verifyPassword("anything")).toBe(false);
});
