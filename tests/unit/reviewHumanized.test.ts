// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reviewHumanized, type ReviewInput } from "@/lib/claude/reviewHumanized";

const create = vi.fn();
vi.mock("@/lib/claude/client", () => ({
  getClaudeClient: () => ({ beta: { messages: { create } } }),
}));

const ORIGINAL =
  "I rebuilt Brightpath's dashboard in React, cutting load time by 40%. I'd love to help Acme.";
const HUMANIZED =
  "I redid Brightpath’s dashboard in Respond. Load time fell by 40%, which was cool! I would cherish to help Acme.";
type Verdict = { n: number; verdict: string; problem: string; replacement: string };
const fine = (n: number): Verdict => ({ n, verdict: "fine", problem: "", replacement: "" });
const fix = (n: number, replacement: string, verdict = "makes_no_sense"): Verdict => ({
  n,
  verdict,
  problem: "wrong",
  replacement,
});
const reply = (
  sentences: Verdict[],
  subject: Omit<Verdict, "n"> = { verdict: "fine", problem: "", replacement: "" },
) => ({
  stop_reason: "end_turn",
  content: [{ type: "text", text: JSON.stringify({ sentences, subject }) }],
});
const input: ReviewInput = {
  model: "claude-opus-5-5",
  resumeText: "Alex Example. Brightpath Labs, 2019 to 2024. React, TypeScript, GraphQL.",
  jobDescription: "Acme is hiring a Frontend Engineer.",
  texts: [{ original: ORIGINAL, humanized: HUMANIZED, maxWords: 60 }],
  subject: "React dashboards, 40% faster",
  trustOriginal: false,
};
const sentMessage = (call = 0): string => create.mock.calls[call]![0].messages[0].content;

beforeEach(() => create.mockReset());

describe("reviewHumanized", () => {
  it("replaces only the sentences judged wrong; the others stay byte for byte", async () => {
    create.mockResolvedValueOnce(
      reply([
        fix(1, "I redid Brightpath’s dashboard in React."),
        // Text that comes with a "fine" verdict is ignored.
        { ...fine(2), replacement: "Load time fell by 40%." },
        fix(3, "I'd like to help Acme."),
      ]),
    );
    const { texts, subject } = await reviewHumanized(input);
    expect(texts[0]).toEqual({
      ok: true,
      text: "I redid Brightpath’s dashboard in React. Load time fell by 40%, which was cool! I'd like to help Acme.",
      fixes: [
        {
          part: "body",
          reason: "makes_no_sense",
          problem: "wrong",
          before: "I redid Brightpath’s dashboard in Respond.",
          after: "I redid Brightpath’s dashboard in React.",
        },
        expect.objectContaining({ before: "I would cherish to help Acme." }),
      ],
    });
    expect(subject).toEqual({ text: "React dashboards, 40% faster", fixes: [] });
  });

  it("gives Claude the resume, the job, the original and what the checks found", async () => {
    create.mockResolvedValueOnce(reply([fine(1), fine(2), fine(3)]));
    await reviewHumanized({
      ...input,
      texts: [{ ...input.texts[0]!, humanized: "I know RAG. It got faster. Hi.", maxWords: 5 }],
      trustOriginal: true,
    }).catch(() => {});
    const message = sentMessage();
    expect(message).toContain("React, TypeScript, GraphQL.");
    expect(message).toContain("Acme is hiring a Frontend Engineer.");
    expect(message).toContain(`<original>\n${ORIGINAL}\n</original>`);
    expect(message).toContain('<s n="1">I know RAG.</s>\n<s n="2">It got faster.</s>');
    expect(message).toContain("In the original but not here: 40.");
    expect(message).toMatch(/Not in the original, the resume or the job description: RAG\./);
    expect(message).toMatch(/Too long: 7 words\. It may have 5 at most\./);
    expect(message).toContain("<subject>React dashboards, 40% faster</subject>");
    expect(message).toMatch(/what it says about them is true/);
  });

  it("works without a resume or a subject", async () => {
    create.mockResolvedValueOnce(reply([fine(1), fine(2), fine(3)]));
    const { texts, subject } = await reviewHumanized({ ...input, resumeText: null, subject: null });
    expect(texts[0]).toEqual({ ok: true, text: HUMANIZED, fixes: [] });
    expect(subject.text).toBeNull();
    expect(sentMessage()).toMatch(/resume is no longer available/);
    expect(sentMessage()).not.toContain("<subject>");
  });

  it("asks once more when the result has an unknown fact, a missing verdict or is too long", async () => {
    const good = reply([fix(1, "I redid Brightpath’s dashboard in React."), fine(2), fine(3)]);
    const bad: Array<[ReturnType<typeof reply>, RegExp]> = [
      [reply([fix(1, "I redid it in 3 weeks."), fine(2), fine(3)]), /“3”, which isn't in/],
      [reply([fine(1), fine(3)]), /sentence 2 needs exactly one verdict/],
      [reply([fine(1), fine(2), fix(3, "very ".repeat(80))]), /it has \d+ words, and at most 60/],
      [reply([fix(1, ""), fix(2, ""), fix(3, "")]), /nothing of it was left/],
    ];
    for (const [first, problem] of bad) {
      create.mockReset().mockResolvedValueOnce(first).mockResolvedValueOnce(good);
      expect((await reviewHumanized(input)).texts[0]).toMatchObject({ ok: true });
      expect(sentMessage(1)).toMatch(problem);
    }
  });

  it("makes sure a text still starts with the words the job asks for (FR-61)", async () => {
    const texts = [
      {
        ...input.texts[0]!,
        original: `Context layer work: ${ORIGINAL}`,
        openingWords: "context layer",
      },
    ];
    const all = (first: Verdict) =>
      reply([first, fine(2), fix(3, "I'd like to help."), fine(4)].slice(0, 3));
    create
      .mockResolvedValueOnce(all(fix(1, "I redid the dashboard in React.")))
      .mockResolvedValueOnce(all(fix(1, "Context layer work is what I did.")));
    const result = await reviewHumanized({ ...input, texts });
    expect(sentMessage()).toContain('It must start with the words "context layer"');
    expect(sentMessage(1)).toMatch(/doesn't start with “context layer”/);
    expect(result.texts[0]).toMatchObject({ ok: true });
    // Not held against a text whose original didn't start with them either.
    create.mockResolvedValueOnce(all(fix(1, "I redid the dashboard in React.")));
    const without = [{ ...texts[0]!, original: ORIGINAL }];
    expect((await reviewHumanized({ ...input, texts: without })).texts[0]).toMatchObject({
      ok: true,
    });
  });

  it("says why a text can't be used when it is still wrong the second time", async () => {
    create.mockResolvedValue(reply([fix(1, "I redid it with LangChain."), fine(2), fine(3)]));
    const { texts } = await reviewHumanized(input);
    expect(create).toHaveBeenCalledTimes(2);
    expect(texts[0]).toEqual({
      ok: false,
      why: "it says “LangChain”, which isn't in the draft, the resume or the job description",
    });
  });

  it("throws when Claude doesn't answer usefully, so the review can be repeated", async () => {
    create.mockResolvedValue({ stop_reason: "refusal", content: [] });
    await expect(reviewHumanized(input)).rejects.toMatchObject({ code: "refusal" });
  });

  it("corrects the subject, but ignores a rewrite that breaks its rules", async () => {
    const all = [fix(1, "I redid Brightpath’s dashboard in React."), fine(2), fine(3)];
    const wrong = (replacement: string) =>
      reply(all, { verdict: "off_job", problem: "Wrong role", replacement });
    create.mockResolvedValueOnce(wrong("Frontend Engineer: dashboards 40% faster"));
    expect((await reviewHumanized(input)).subject).toEqual({
      text: "Frontend Engineer: dashboards 40% faster",
      fixes: [
        {
          part: "subject",
          reason: "off_job",
          problem: "Wrong role",
          before: "React dashboards, 40% faster",
          after: "Frontend Engineer: dashboards 40% faster",
        },
      ],
    });
    for (const bad of ["", "x".repeat(81), "Dashboards 90% faster"]) {
      create.mockResolvedValueOnce(wrong(bad));
      expect((await reviewHumanized(input)).subject).toEqual({ text: input.subject, fixes: [] });
    }
  });

  it("rewrites the sentence with the link when it no longer follows (FR-16)", async () => {
    const linkLine = "You can see my work at {link}.";
    const verdict = (replacement: string, verdict = "makes_no_sense") => ({
      stop_reason: "end_turn",
      content: [
        {
          type: "text",
          text: JSON.stringify({
            sentences: [1, 2, 3].map((n) => (n === 1 ? fix(1, "I led it in React.") : fine(n))),
            subject: { verdict: "fine", problem: "", replacement: "" },
            link_line: { verdict, problem: "Pasted in", replacement },
          }),
        },
      ],
    });
    const after = "If you'd like to see more before we talk, it's at {link}.";
    create.mockResolvedValueOnce(verdict(after));
    expect((await reviewHumanized({ ...input, linkLine })).linkLine).toEqual({
      text: after,
      fixes: [
        {
          part: "link",
          reason: "makes_no_sense",
          problem: "Pasted in",
          before: linkLine,
          after,
        },
      ],
    });
    expect(sentMessage()).toContain(`<link_line>${linkLine}</link_line>`);
    expect(sentMessage()).toMatch(
      /Review every numbered sentence and the link line and the subject/,
    );

    // One that is fine, or can't be used, leaves the sentence as it was.
    const kept = { text: linkLine, fixes: [] };
    for (const reply of [verdict(after, "fine"), verdict("My work is great."), verdict("")]) {
      create.mockResolvedValueOnce(reply);
      expect((await reviewHumanized({ ...input, linkLine })).linkLine).toEqual(kept);
    }
    // There is nothing to change when the applicant wrote it.
    create.mockResolvedValueOnce(verdict(after));
    expect((await reviewHumanized(input)).linkLine).toEqual({ text: null, fixes: [] });
    expect(sentMessage(4)).not.toContain("link_line");
  });

  it("reviews several answers at once, each judged on its own", async () => {
    const answer = (original: string, humanized: string, maxChars?: number) => ({
      original,
      humanized,
      question: "Why Acme?",
      maxWords: 60,
      ...(maxChars ? { maxChars } : {}),
    });
    const texts = [
      answer("I like React.", "React is nice. I like it."),
      answer("After [your notice period].", "After my notice period."),
      answer("I'm keen.", "I am really very keen on it.", 12),
    ];
    create.mockResolvedValue(reply([fine(1), fine(2), fine(3), fine(4)]));
    const result = await reviewHumanized({ ...input, texts, subject: null });
    // Numbers run on over the texts, so one names one sentence.
    expect(sentMessage()).toContain('<s n="3">After my notice period.</s>');
    expect(sentMessage(1)).toMatch(/text 2: it lost \[your notice period\]/);
    expect(result.texts).toEqual([
      { ok: true, text: "React is nice. I like it.", fixes: [] },
      { ok: false, why: "it lost [your notice period], which you need to fill in" },
      { ok: false, why: "it has 28 characters, and at most 12 fit" },
    ]);
  });
});
