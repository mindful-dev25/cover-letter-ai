import { z } from "zod";
import type { OutputType } from "@/lib/schemas/draft";

/** JSON schema for `output_config.format` (FR-19, FR-20, CL-4). */
export const LETTER_OUTPUT_JSON_SCHEMA = {
  type: "object",
  properties: {
    subject: { type: "string", description: "Email subject line; empty for cover letters." },
    body: { type: "string", description: "The 2–3 sentence body only." },
    company: { type: "string", description: "Hiring company from the job description, or empty." },
    role: { type: "string", description: "Job title from the job description, or empty." },
    contact_name: {
      type: "string",
      description: "Hiring contact's name if the job description names one, or empty.",
    },
  },
  required: ["subject", "body", "company", "role", "contact_name"],
  additionalProperties: false,
} as const;

export const ClaudeLetterSchema = z.object({
  subject: z.string(),
  body: z.string(),
  company: z.string(),
  role: z.string(),
  contact_name: z.string(),
});
export type ClaudeLetter = z.infer<typeof ClaudeLetterSchema>;

export const MAX_SUBJECT_CHARS = 80;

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
const URL_LIKE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|io|dev|net|org|app|me)\b)/i;

/**
 * Checks Claude's output against the format rules (FR-15, FR-17, CL-5).
 * Returns the problems found, empty when the output is usable.
 */
export function findOutputProblems(output: ClaudeLetter, outputType: OutputType): string[] {
  const problems: string[] = [];
  const body = output.body.trim();
  const sentences = countSentences(body);
  if (sentences < 2 || sentences > 3) {
    problems.push(`the body must be 2 or 3 sentences, but it has ${sentences}`);
  }
  if (GREETING.test(body)) problems.push("the body must not start with a greeting");
  if (SIGN_OFF.test(body)) problems.push("the body must not end with a sign-off");
  if (URL_LIKE.test(body)) problems.push("the body must not contain a URL or portfolio line");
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
  };
}
