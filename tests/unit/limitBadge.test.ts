import { describe, expect, it } from "vitest";
import { formatNextAvailable } from "@/components/generator/LimitBadge";

describe("formatNextAvailable (FR-46)", () => {
  const now = new Date(2026, 11, 4, 9, 0);
  const at = (day: number, hour: number, minute: number) =>
    new Date(2026, 11, day, hour, minute).toISOString();

  it("says today, tomorrow or the date", () => {
    expect(formatNextAvailable(at(4, 15, 42), now)).toMatch(/^at 3:42\s?PM$/);
    expect(formatNextAvailable(at(5, 8, 5), now)).toMatch(/^tomorrow at 8:05\s?AM$/);
    expect(formatNextAvailable(at(7, 8, 5), now)).toMatch(/^on Mon, Dec 7 at 8:05\s?AM$/);
  });
});
