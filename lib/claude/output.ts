import { z } from "zod";
import { QUESTION_LIMITS, type OutputType } from "@/lib/schemas/draft";
import { countWords } from "@/lib/text/limits";

/** JSON schema for `output_config.format` (FR-19, FR-20, CL-4). */
export const LETTER_OUTPUT_JSON_SCHEMA = {
  type: "object",
  properties: {
    subject: { type: "string", description: "Email subject line; empty for cover letters." },
    body: { type: "string", description: "The 3 sentence body only." },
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
  required: ["subject", "body", "company", "role", "contact_name", "questions"],
  additionalProperties: false,
} as const;

export const ClaudeLetterSchema = z.object({
  subject: z.string(),
  body: z.string(),
  company: z.string(),
  role: z.string(),
  contact_name: z.string(),
  // Older answers (and the test mocks) may leave it out.
  questions: z.array(z.string()).default([]),
});
/** Input type, so callers and tests may leave `questions` out. */
export type ClaudeLetter = z.input<typeof ClaudeLetterSchema>;

export const MAX_SUBJECT_CHARS = 80;
/** The subject length Claude is asked for: fits an inbox, and leaves headroom before the check. */
export const TARGET_SUBJECT_CHARS = 60;
/** The length Claude aims for, and the most it is asked to write (FR-15). */
export const TARGET_BODY_WORDS = 50;
export const MAX_BODY_WORDS = 60;
/** The sentences Claude is asked to write (FR-15). */
export const BODY_SENTENCES = 3;
/**
 * What the check accepts, a little beyond what Claude is asked for. Claude counts words a bit
 * differently ("40%", "React-based", "Brightpath Labs'") and sometimes ends a few words over; a
 * draft that is 2 words long or one sentence off is fine, and failing it showed an error instead.
 * Only drafts clearly off are sent back to Claude.
 */
export const BODY_LIMITS = {
  maxWords: MAX_BODY_WORDS + 10,
  minSentences: BODY_SENTENCES - 1,
  maxSentences: BODY_SENTENCES + 1,
} as const;

export { countWords } from "@/lib/text/limits";

// Abbreviations whose dot doesn't end a sentence.
const ABBREVIATIONS =
  /\b(?:e\.g|i\.e|etc|vs|approx|Mr|Mrs|Ms|Dr|Prof|Inc|Ltd|Co|Corp|Jr|Sr|St|No|U\.S|U\.K)\./gi;

/** Counts sentences: runs of text ending in . ! or ? (or the end of the text). */
export function countSentences(text: string): number {
  const cleaned = text.replace(ABBREVIATIONS, (m) => m.replace(/\./g, "")).trim();
  if (!cleaned) return 0;
  return cleaned.split(/(?<=[.!?])["'”’)\]]*\s+/).filter((s) => /\w/.test(s)).length;
}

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

const clean = (value: string) => value.trim().replace(/\s+/g, " ") || null;

/** Tidies the fields the app stores (FR-19). The subject is dropped for cover letters. */
export function normalizeOutput(output: ClaudeLetter, outputType: OutputType) {
  return {
    subject: outputType === "email" ? clean(output.subject) : null,
    body: output.body
      .trim()
      .replace(/[ \t]+/g, " ")
      .replace(/\s*\n\s*/g, " "),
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
