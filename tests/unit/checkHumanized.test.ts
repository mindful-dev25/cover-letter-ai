// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyFixes, CHECK_SETTINGS, checkHumanized } from "@/lib/claude/checkHumanized";

const create = vi.fn();
vi.mock("@/lib/claude/client", () => ({
  getClaudeClient: () => ({ beta: { messages: { create } } }),
}));

const ORIGINAL =
  "I rebuilt Brightpath's dashboard in React, cutting load time by 40%. I'd love to help.";
const HUMANIZED =
  "I redid Brightpath’s dashboard in Respond, and load time fell by 40%. I would cherish to help.";
const fix = (find: string, replace: string) => ({ problem: "wrong", find, replace });
const reply = (fixes: unknown[]) => ({
  stop_reason: "end_turn",
  content: [{ type: "text", text: JSON.stringify({ fixes }) }],
});
const input = { model: "claude-opus-5-5" as const, original: ORIGINAL, humanized: HUMANIZED };

beforeEach(() => create.mockReset());

describe("applyFixes", () => {
  it("replaces only the named passages, in any order", () => {
    const fixes = [fix("cherish", "love"), fix("Respond", "React")];
    expect(applyFixes(HUMANIZED, fixes)).toEqual({
      text: "I redid Brightpath’s dashboard in React, and load time fell by 40%. I would love to help.",
      problems: [],
    });
  });

  it("finds a passage whose quotes Claude straightened", () => {
    expect(
      applyFixes(HUMANIZED, [fix("Brightpath's dashboard", "Brightpath's site")]).text,
    ).toMatch(/^I redid Brightpath's site in Respond/);
  });

  it("keeps $ patterns in a replacement as text, and tidies removed passages", () => {
    expect(applyFixes("It cost a lot, really.", [fix("a lot", "$& $1")]).text).toBe(
      "It cost $& $1, really.",
    );
    expect(applyFixes("It works really.", [fix("really", "")]).text).toBe("It works.");
  });

  it("refuses passages that are missing, repeated, empty or overlapping", () => {
    const problem = (...fixes: ReturnType<typeof fix>[]) =>
      applyFixes(HUMANIZED, fixes).problems[0];
    expect(problem(fix("in Angular", "in React"))).toMatch(/not in the humanized text/);
    expect(problem(fix("  ", "x"))).toMatch(/not in the humanized text/);
    expect(problem(fix("I ", "We "))).toMatch(/more than once/);
    expect(problem(fix("in Respond", "a"), fix("Respond, and", "b"))).toMatch(/overlap/);
    expect(problem(fix(HUMANIZED, ""))).toMatch(/no text/);
  });
});

describe("checkHumanized", () => {
  it("returns the humanized text untouched when nothing is wrong", async () => {
    create.mockResolvedValueOnce(reply([]));
    expect(await checkHumanized(input)).toEqual({ text: HUMANIZED, fixes: [] });
    const [params, options] = create.mock.calls[0]!;
    expect(params.messages[0].content).toContain(`<original>\n${ORIGINAL}\n</original>`);
    expect(params.messages[0].content).toContain(`<humanized>\n${HUMANIZED}\n</humanized>`);
    expect(options.timeout).toBeLessThanOrEqual(CHECK_SETTINGS.totalBudgetMs);
  });

  it("asks again when a fix can't be placed", async () => {
    create
      .mockResolvedValueOnce(reply([fix("in Angular", "in React")]))
      .mockResolvedValueOnce(reply([fix("Respond", "React")]));
    const result = await checkHumanized(input);
    expect(result.text).toContain("in React, and");
    // Only the fixes that were used are reported, with their reason (FR-60).
    expect(result.fixes).toEqual([{ problem: "wrong", before: "Respond", after: "React" }]);
    expect(create.mock.calls[1]![0].messages[0].content).toMatch(/fix 1 is not in the humanized/);
  });

  it("throws rather than returning text it couldn't check", async () => {
    create.mockResolvedValue(reply([fix("in Angular", "in React")]));
    await expect(checkHumanized(input)).rejects.toMatchObject({ code: "invalid_output" });
    expect(create).toHaveBeenCalledTimes(2);
  });
});
