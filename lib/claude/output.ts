import { z } from "zod";
import { QUESTION_LIMITS, type OutputType } from "@/lib/schemas/draft";
import { LINK } from "@/lib/letter/templates";
import { countWords } from "@/lib/text/limits";
import { unknownFacts } from "@/lib/text/facts";
import { splitSentences } from "@/lib/text/sentences";

/**
 * JSON schema for `output_config.format` (FR-19, FR-20, CL-4). Claude fills the fields in this
 * order, so it settles what the job needs, what proves it, what the applicant would change and why
 * they want this job before it writes a word (FR-61).
 */
export const LETTER_OUTPUT_JSON_SCHEMA = {
  type: "object",
  properties: {
    job_need: {
      type: "string",
      description: "The main thing this hire will do or fix, in one plain sentence.",
    },
    instructions: {
      type: "array",
      items: { type: "string" },
      description: "What the job description tells applicants to put in what they write, or [].",
    },
    opening_words: {
      type: "string",
      description:
        "The exact words the job description says the application must start with, or empty.",
    },
    evidence: {
      type: "array",
      items: { type: "string" },
      description: "One or two passages that prove it, copied word for word from the resume.",
    },
    impact: {
      type: "string",
      description: "What would get better for the company with this applicant, in one sentence.",
    },
    draw: {
      type: "string",
      description:
        "What about this job would excite this applicant most, and what in the resume shows it.",
    },
    body: { type: "string", description: "The body only." },
    portfolio_line: {
      type: "string",
      description: `One sentence that follows the body and holds ${LINK} once.`,
    },
    subject: { type: "string", description: "Email subject line; empty for cover letters." },
    other_subjects: {
      type: "array",
      items: { type: "string" },
      description: "Two different subject lines to choose from; [] for cover letters.",
    },
    company: { type: "string", description: "Hiring company from the job description, or empty." },
    role: { type: "string", description: "Job title from the job description, or empty." },
    contact_name: {
      type: "string",
      description: "Hiring contact's name if the job description names one, or empty.",
    },
    questions: {
      type: "array",
      items: { type: "string" },
      description: "Questions the application asks the applicant to answer, word for word.",
    },
  },
  required: [
    "job_need",
    "instructions",
    "opening_words",
    "evidence",
    "impact",
    "draw",
    "body",
    "portfolio_line",
    "subject",
    "other_subjects",
    "company",
    "role",
    "contact_name",
    "questions",
  ],
  additionalProperties: false,
} as const;

export const ClaudeLetterSchema = z.object({
  subject: z.string(),
  body: z.string(),
  company: z.string(),
  role: z.string(),
  contact_name: z.string(),
  // Older answers (and the test mocks) may leave these out.
  questions: z.array(z.string()).default([]),
  other_subjects: z.array(z.string()).default([]),
  opening_words: z.string().default(""),
  evidence: z.array(z.string()).default([]),
  portfolio_line: z.string().optional(),
});
/** Input type, so callers and tests may leave the fields with a default out. */
export type ClaudeLetter = z.input<typeof ClaudeLetterSchema>;

export const MAX_SUBJECT_CHARS = 80;
/** The subject length Claude is asked for: fits an inbox, and leaves headroom before the check. */
export const TARGET_SUBJECT_CHARS = 60;
/** Subjects to choose from, the one Claude prefers included (FR-62). */
export const MAX_SUBJECT_OPTIONS = 3;
/** The length Claude aims for, and the most it is asked to write (FR-15). */
export const TARGET_BODY_WORDS = 80;
export const MAX_BODY_WORDS = 100;
/**
 * The most words a letter's humanized body may have. One the applicant or Claude made longer may
 * stay that long.
 */
export const humanizedMaxWords = (sent: string, most = MAX_BODY_WORDS): number =>
  Math.max(most, countWords(sent));
/** The sentences Claude is asked to write (FR-15). */
export const BODY_SENTENCES = "4 or 5";
/**
 * What the check accepts, a little beyond what Claude is asked for. Claude counts words a bit
 * differently ("40%", "React-based", "Brightpath Labs'") and sometimes ends a few words over; a
 * draft that is 2 words long or one sentence off is fine, and failing it showed an error instead.
 * Only drafts clearly off are sent back to Claude. The fewest sentences are for revisions: the
 * applicant can ask for a shorter letter, and older drafts have 3.
 */
export const BODY_LIMITS = {
  maxWords: MAX_BODY_WORDS + 10,
  minSentences: 2,
  maxSentences: 6,
} as const;

export { countWords } from "@/lib/text/limits";

/** Counts sentences: runs of text ending in . ! or ? (or the end of the text). */
export const countSentences = (text: string): number => splitSentences(text).length;

const GREETING = /^\s*(hi|hello|hey|dear|greetings)\b/i;
// "Sincerely" etc. with any punctuation; words that can also end a normal sentence
// ("my best.") only with a trailing comma.
const SIGN_OFF =
  /\b(?:(?:sincerely|best regards|kind regards|warm regards)[,.!]?|(?:thank you|thanks|regards|best|cheers),)\s*$/i;
const URL_PREFIX = /https?:\/\/|\bwww\./i;
// A bare domain like "alex.dev". Case-sensitive on purpose: tech and company names written with
// capitals ("ASP.NET", "VB.NET", "Booking.com") are not links, and failing them failed every
// draft for a .NET job (Claude keeps naming the stack, even when told to fix it).
const BARE_DOMAIN = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|io|dev|net|org|app|me)\b/g;
// Lowercase library names that look like domains.
const NOT_LINKS = new Set(["socket.io", "pusher.io", "dev.to"]);

/** Whether the text holds a web address: a protocol, "www." or a lowercase bare domain. */
export function containsUrl(text: string): boolean {
  if (URL_PREFIX.test(text)) return true;
  return [...text.matchAll(BARE_DOMAIN)].some((m) => !NOT_LINKS.has(m[0]));
}

/**
 * Checks Claude's output against the format rules (FR-15, FR-17, CL-5).
 * Returns the problems found, empty when the output is usable.
 */
export function findOutputProblems(output: ClaudeLetter, outputType: OutputType): string[] {
  const problems: string[] = [];
  const body = output.body.trim();
  const sentences = countSentences(body);
  if (sentences < BODY_LIMITS.minSentences || sentences > BODY_LIMITS.maxSentences) {
    problems.push(`the body must be ${BODY_SENTENCES} sentences, but it has ${sentences}`);
  }
  const words = countWords(body);
  if (words > BODY_LIMITS.maxWords) {
    problems.push(`the body must be ${MAX_BODY_WORDS} words at most, but it has ${words}`);
  }
  if (GREETING.test(body)) problems.push("the body must not start with a greeting");
  if (SIGN_OFF.test(body)) problems.push("the body must not end with a sign-off");
  if (containsUrl(body)) problems.push("the body must not contain a URL or portfolio line");
  if (/you can see my work/i.test(body))
    problems.push("the body must not include the portfolio line");
  if (outputType === "email") {
    const subject = output.subject.trim();
    if (!subject) problems.push("an email needs a subject");
    else if (subject.length > MAX_SUBJECT_CHARS) {
      problems.push(`the subject must be under ${MAX_SUBJECT_CHARS} characters`);
    }
  }
  return problems;
}

const MAX_LINK_LINE_WORDS = 25;

/** What is wrong with a sentence for the portfolio link (FR-16), or null when it can be used. */
export function linkLineProblem(line: string): string | null {
  const around = line.split(LINK);
  if (around.length !== 2) return `it must hold ${LINK} exactly once`;
  const words = around.join(" ");
  if (containsUrl(words)) return `it must not hold a web address, only ${LINK}`;
  if (/[[\]{}<>\n]/.test(words)) return "it must be plain text";
  if (words.includes("—")) return "it has an em dash";
  if (countSentences(line) !== 1) return "it must be one sentence";
  if (countWords(line) > MAX_LINK_LINE_WORDS) return "it is too long";
  return null;
}

/** The sentence for the link, tidied, or null when it can't be used. */
export function cleanLinkLine(line: string | undefined): string | null {
  const text = (line ?? "").trim().replace(/\s+/g, " ");
  if (!text || linkLineProblem(text)) return null;
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** What a letter is written from, to compare it with. */
export type LetterSources = {
  resumeText: string | null;
  jobDescription: string;
  /** For a revision: the current letter and the feedback, which can add true facts. */
  other?: string;
};

/** Letters and digits only, so line breaks, bullets and curly quotes don't matter. */
const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

const MAX_OPENING_CHARS = 80;

/**
 * The words the application must start with (FR-61), or null. Only words that are really in the
 * job description count: they are put in the applicant's mouth, so a mistake would show.
 */
export function openingWords(output: ClaudeLetter, jobDescription: string): string | null {
  const words = (output.opening_words ?? "").trim().replace(/^["'“‘]+|["'”’.,:]+$/g, "");
  const usable =
    bare(words) &&
    words.length <= MAX_OPENING_CHARS &&
    !containsUrl(words) &&
    bare(jobDescription).includes(bare(words));
  return usable ? words : null;
}

export const startsWithWords = (text: string, words: string): boolean =>
  bare(text).startsWith(bare(words));

/**
 * Flaws a program can find by comparing the letter with its sources (FR-61). Worth asking Claude
 * again, but not worth failing a draft for: "six years" may be worked out from dates.
 */
export function findOutputFlaws(output: ClaudeLetter, sources: LetterSources): string[] {
  const flaws: string[] = [];
  const { resumeText, jobDescription, other = "" } = sources;
  const opening = openingWords(output, jobDescription);
  if (opening && !startsWithWords(output.body, opening)) {
    flaws.push(`the job description says to start with "${opening}", but the body doesn't`);
  }
  if (output.body.includes("—")) flaws.push("the body has an em dash");
  const link = output.portfolio_line?.trim();
  const linkProblem = link === undefined ? null : linkLineProblem(link);
  if (linkProblem) flaws.push(`"portfolio_line" can't be used: ${linkProblem}`);
  if (!resumeText) return flaws;
  const known = [resumeText, jobDescription, other];
  const unknown = unknownFacts(`${output.subject}\n${output.body}\n${link ?? ""}`, known);
  if (unknown.length > 0) {
    flaws.push(`${unknown.join(", ")} is in neither the resume nor the job description`);
  }
  const resume = bare(resumeText);
  if ((output.evidence ?? []).some((quote) => !resume.includes(bare(quote)))) {
    flaws.push('"evidence" must be copied word for word from the resume');
  }
  return flaws;
}

const clean = (value: string) => value.trim().replace(/\s+/g, " ") || null;

/** Tidies the fields the app stores (FR-19). The subject is dropped for cover letters. */
export function normalizeOutput(
  output: ClaudeLetter,
  outputType: OutputType,
  jobDescription: string,
) {
  const subject = outputType === "email" ? clean(output.subject) : null;
  return {
    subject,
    // The subject and the others to choose from (FR-62), without ones that are too long.
    subjectOptions: subject
      ? [...new Set([subject, ...(output.other_subjects ?? []).flatMap((s) => clean(s) ?? [])])]
          .filter((s) => s.length <= MAX_SUBJECT_CHARS)
          .slice(0, MAX_SUBJECT_OPTIONS)
      : [],
    openingWords: openingWords(output, jobDescription),
    body: output.body
      .trim()
      .replace(/[ \t]+/g, " ")
      .replace(/\s*\n\s*/g, " "),
    linkLine: cleanLinkLine(output.portfolio_line),
    company: clean(output.company),
    role: clean(output.role),
    contactName: clean(output.contact_name),
    questions: cleanQuestions(output.questions ?? []),
  };
}

/** The application questions, tidied, without repeats, within the limits (FR-51). */
export function cleanQuestions(questions: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of questions) {
    const question = raw.trim().replace(/\s+/g, " ").slice(0, QUESTION_LIMITS.questionChars);
    const key = question.toLowerCase();
    if (!question || seen.has(key)) continue;
    seen.add(key);
    result.push(question);
  }
  return result.slice(0, QUESTION_LIMITS.maxQuestions);
}
