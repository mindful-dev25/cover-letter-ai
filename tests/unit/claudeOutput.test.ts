import { describe, expect, it } from "vitest";
import {
  countSentences,
  countWords,
  findOutputProblems,
  MAX_BODY_WORDS,
  normalizeOutput,
} from "@/lib/claude/output";
import { buildGenerateMessage, buildSystemPrompt } from "@/lib/claude/prompts";

const output = (body: string, subject = "Application for Frontend Engineer – Acme") => ({
  subject,
  body,
  company: " Acme ",
  role: "Frontend Engineer",
  contact_name: "",
});
const two = "I led the rebuild of Brightpath's dashboard in React. It cut load time by 40%.";

describe("countSentences", () => {
  it("counts sentences and ignores common abbreviations and decimals", () => {
    expect(countSentences(two)).toBe(2);
    expect(
      countSentences("I used React, e.g. hooks and Next.js 3.5 at Acme Inc. in the U.S. daily."),
    ).toBe(1);
    expect(countSentences('One. "Two!" Three? Four.')).toBe(4);
    expect(countSentences("")).toBe(0);
  });
});

describe("findOutputProblems", () => {
  it("accepts a short 2 sentence body", () => {
    expect(findOutputProblems(output(two), "email")).toEqual([]);
    expect(findOutputProblems(output(two), "cover_letter")).toEqual([]);
  });

  it("rejects a body over the word limit (FR-15)", () => {
    const long = `I ${"really ".repeat(30)}loved it. And ${"very ".repeat(30)}much so.`;
    expect(countWords(long)).toBeGreaterThan(MAX_BODY_WORDS);
    expect(findOutputProblems(output(long), "email")).toContainEqual(
      expect.stringMatching(new RegExp(`${MAX_BODY_WORDS} words at most`)),
    );
  });

  it("rejects wrong sentence counts, greetings, sign-offs and URLs (FR-15, CL-5)", () => {
    expect(findOutputProblems(output("Just one sentence."), "email")[0]).toMatch(/must be 2/);
    expect(findOutputProblems(output(`${two} Three.`), "email")[0]).toMatch(/has 3/);
    expect(findOutputProblems(output(`Hi there, ${two}`), "email")).toContainEqual(
      expect.stringMatching(/greeting/),
    );
    expect(findOutputProblems(output(`${two} Sincerely,`), "email")).toContainEqual(
      expect.stringMatching(/sign-off/),
    );
    expect(findOutputProblems(output(`${two} Thank you,`), "email")).toContainEqual(
      expect.stringMatching(/sign-off/),
    );
    expect(findOutputProblems(output("I shipped it. I will do my best."), "email")).toEqual([]);
    expect(findOutputProblems(output(`${two} See alex.example.com.`), "email")).toContainEqual(
      expect.stringMatching(/URL/),
    );
  });

  it("needs a short subject for emails only (FR-17)", () => {
    expect(findOutputProblems(output(two, ""), "email")).toContainEqual(
      expect.stringMatching(/subject/),
    );
    expect(findOutputProblems(output(two, "x".repeat(81)), "email")[0]).toMatch(/80/);
    expect(findOutputProblems(output(two, ""), "cover_letter")).toEqual([]);
  });
});

describe("normalizeOutput", () => {
  it("trims fields, turns empty strings into null and drops the cover letter subject", () => {
    expect(normalizeOutput(output(`${two}\n`), "cover_letter")).toEqual({
      subject: null,
      body: two,
      company: "Acme",
      role: "Frontend Engineer",
      contactName: null,
      questions: [],
    });
    expect(normalizeOutput(output(two), "email").subject).toBe(
      "Application for Frontend Engineer – Acme",
    );
  });

  it("tidies the questions found, drops repeats and keeps at most 15 (FR-51)", () => {
    const many = Array.from({ length: 20 }, (_, i) => `Question ${i}?`);
    const found = normalizeOutput(
      { ...output(two), questions: ["  Why  Acme?\n", "why acme?", "", ...many] },
      "email",
    ).questions;
    expect(found[0]).toBe("Why Acme?");
    expect(found).toHaveLength(15);
    expect(found.filter((q) => /why acme/i.test(q))).toHaveLength(1);
  });
});

describe("prompts", () => {
  it("states the rules and the format for each output type (CL-5)", () => {
    const email = buildSystemPrompt("email");
    expect(email).toMatch(/Exactly 2 short sentences, 40 words at most/);
    expect(email).toMatch(/Warm and friendly/);
    expect(email).toMatch(/Never invent/);
    expect(email).toMatch(/"questions": the questions the application asks/);
    expect(email).toMatch(/Thank you,/);
    expect(buildSystemPrompt("cover_letter")).toMatch(/empty string for "subject"/);
  });

  it("wraps resume and job description in tags and adds retry notes", () => {
    const message = buildGenerateMessage({
      resumeText: "RESUME",
      jobDescription: "JOB",
      problems: ["the body must be 2 sentences, but it has 4"],
    });
    expect(message).toMatch(/<resume>\nRESUME\n<\/resume>/);
    expect(message).toMatch(/<job_description>\nJOB\n<\/job_description>/);
    expect(message).toMatch(/rejected because the body must be 2 sentences/);
  });
});
