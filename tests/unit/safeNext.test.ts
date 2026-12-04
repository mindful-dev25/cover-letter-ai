import { expect, it } from "vitest";
import { safeNextPath } from "@/lib/auth/safeNext";

it("keeps same-site paths and rejects anything else", () => {
  expect(safeNextPath("/resumes")).toBe("/resumes");
  expect(safeNextPath("/history?q=acme")).toBe("/history?q=acme");
  expect(safeNextPath(null)).toBe("/");
  expect(safeNextPath("https://evil.example")).toBe("/");
  expect(safeNextPath("//evil.example")).toBe("/");
  expect(safeNextPath("/\\evil.example")).toBe("/");
  expect(safeNextPath("/login")).toBe("/");
  expect(safeNextPath("/api/auth/session")).toBe("/");
});
