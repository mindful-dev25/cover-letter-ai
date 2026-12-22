import { describe, expect, it } from "vitest";
import {
  countSentences,
  countWords,
  findOutputProblems,
  BODY_LIMITS,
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
const three =
  "I led the rebuild of Brightpath's dashboard in React. It cut load time by 40%. I'd love to do that for you.";

describe("countSentences", () => {
  it("counts sentences and ignores common abbreviations and decimals", () => {
    expect(countSentences(three)).toBe(3);
    expect(
      countSentences("I used React, e.g. hooks and Next.js 3.5 at Acme Inc. in the U.S. daily."),
    ).toBe(1);
    expect(countSentences('One. "Two!" Three? Four.')).toBe(4);
    expect(countSentences("")).toBe(0);
  });
});

describe("findOutputProblems", () => {
  it("accepts a short 3 sentence body", () => {
    expect(findOutputProblems(output(three), "email")).toEqual([]);
    expect(findOutputProblems(output(three), "cover_letter")).toEqual([]);
  });

  it("rejects a body well over the word limit (FR-15)", () => {
    const long = `I ${"really ".repeat(35)}loved it. And ${"very ".repeat(35)}much so. Truly.`;
    expect(countWords(long)).toBeGreaterThan(BODY_LIMITS.maxWords);
    expect(findOutputProblems(output(long), "email")).toContainEqual(
      expect.stringMatching(new RegExp(`${MAX_BODY_WORDS} words at most, but it has 77`)),
    );
  });

  it("accepts a body a few words over, or a sentence off, rather than failing the draft", () => {
    // 62 words: the draft that failed in production.
    const near = `I ${"really ".repeat(27)}loved it. And ${"very ".repeat(28)}much so. Truly.`;
    expect(countWords(near)).toBe(62);
    expect(findOutputProblems(output(near), "email")).toEqual([]);
    expect(findOutputProblems(output("I shipped it. I'd love to help."), "email")).toEqual([]);
    expect(findOutputProblems(output(`${three} Four.`), "email")).toEqual([]);
  });

  it("rejects wrong sentence counts, greetings, sign-offs and URLs (FR-15, CL-5)", () => {
    expect(findOutputProblems(output("Just one sentence."), "email")[0]).toMatch(/must be 3/);
    expect(findOutputProblems(output(`${three} Four. Five.`), "email")[0]).toMatch(/has 5/);
    expect(findOutputProblems(output(`Hi there, ${three}`), "email")).toContainEqual(
      expect.stringMatching(/greeting/),
    );
    expect(findOutputProblems(output(`${three} Sincerely,`), "email")).toContainEqual(
      expect.stringMatching(/sign-off/),
    );
    expect(findOutputProblems(output(`${three} Thank you,`), "email")).toContainEqual(
      expect.stringMatching(/sign-off/),
    );
    expect(
      findOutputProblems(output("I shipped it. I will do my best. Thanks a lot."), "email"),
    ).toEqual([]);
    expect(findOutputProblems(output(`${three} See alex.example.com.`), "email")).toContainEqual(
      expect.stringMatching(/URL/),
    );
    for (const link of ["https://alex.example.com", "www.alex.io", "alex.dev/work"]) {
      expect(findOutputProblems(output(`${three} See ${link}.`), "email")).toContainEqual(
        expect.stringMatching(/URL/),
      );
    }
  });

  it("doesn't mistake tech or company names for URLs", () => {
    const stack =
      "I built ASP.NET Core and VB.NET services with Node.js and Socket.io. I shipped them at Booking.com. I'd love to help John Galt.";
    expect(findOutputProblems(output(stack), "email")).toEqual([]);
    expect(findOutputProblems(output(stack.replace("Socket.io", "socket.io")), "email")).toEqual(
      [],
    );
  });

  it("needs a short subject for emails only (FR-17)", () => {
    expect(findOutputProblems(output(three, ""), "email")).toContainEqual(
      expect.stringMatching(/subject/),
    );
    expect(findOutputProblems(output(three, "x".repeat(81)), "email")[0]).toMatch(/80/);
    expect(findOutputProblems(output(three, ""), "cover_letter")).toEqual([]);
  });
});

describe("normalizeOutput", () => {
  it("trims fields, turns empty strings into null and drops the cover letter subject", () => {
    expect(normalizeOutput(output(`${three}\n`), "cover_letter")).toEqual({
      subject: null,
      body: three,
      company: "Acme",
      role: "Frontend Engineer",
      contactName: null,
      questions: [],
    });
    expect(normalizeOutput(output(three), "email").subject).toBe(
      "Application for Frontend Engineer – Acme",
    );
  });

  it("tidies the questions found, drops repeats and keeps at most 15 (FR-51)", () => {
    const many = Array.from({ length: 20 }, (_, i) => `Question ${i}?`);
    const found = normalizeOutput(
      { ...output(three), questions: ["  Why  Acme?\n", "why acme?", "", ...many] },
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
    expect(email).toMatch(/Exactly 3 short sentences, about 50 words and never more than 60/);
    expect(email).toMatch(/Warm and friendly/);
    expect(email).toMatch(/Never invent/);
    expect(email).toMatch(/If another applicant could send the same sentence/);
    expect(email).toMatch(/never from added detail/);
    expect(email).toMatch(/subject of at most 60 characters/);
    expect(email).toMatch(/"questions": the questions the application asks/);
    expect(email).toMatch(/Thank you,/);
    expect(buildSystemPrompt("cover_letter")).toMatch(/empty string for "subject"/);
  });

  it("wraps resume and job description in tags and adds retry notes", () => {
    const message = buildGenerateMessage({
      resumeText: "RESUME",
      jobDescription: "JOB",
      problems: ["the body must be 3 sentences, but it has 4"],
    });
    expect(message).toMatch(/<resume>\nRESUME\n<\/resume>/);
    expect(message).toMatch(/<job_description>\nJOB\n<\/job_description>/);
    expect(message).toMatch(/rejected because the body must be 3 sentences/);
  });
});
