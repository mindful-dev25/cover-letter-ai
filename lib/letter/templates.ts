import type { OutputType } from "@/lib/schemas/draft";

/** The fixed parts of every letter (FR-16 – FR-18). Claude only writes the body and subject. */
export const portfolioLine = (url: string) => `You can see my work at ${url}.`;

const TITLES = /^(mr|mrs|ms|miss|mx|dr|prof)\.?\s+/i;

/** "Ms. Jane Doe" -> "Jane". Empty or missing -> null. */
export function firstName(contactName: string | null | undefined): string | null {
  const name = contactName?.trim().replace(TITLES, "").trim();
  if (!name) return null;
  return name.split(/\s+/)[0] ?? null;
}

/** "Hi Jane," / "Hi Hiring Team," for emails; "Dear Jane Doe," / "Dear Hiring Manager," otherwise. */
export function greeting(outputType: OutputType, contactName: string | null | undefined): string {
  if (outputType === "email") return `Hi ${firstName(contactName) ?? "Hiring Team"},`;
  const name = contactName?.trim();
  return `Dear ${name || "Hiring Manager"},`;
}

export function signOff(outputType: OutputType, applicantName: string): string {
  return `${outputType === "email" ? "Thank you," : "Sincerely,"}\n${applicantName.trim()}`;
}

export type LetterParts = {
  outputType: OutputType;
  body: string;
  contactName: string | null;
  applicantName: string;
  portfolioUrl: string;
};

/**
 * The letter as shown and exported, without the email subject (that has its own field):
 * greeting, body, portfolio line, sign-off.
 */
export function assembleLetter(parts: LetterParts): string {
  return [
    greeting(parts.outputType, parts.contactName),
    parts.body.trim(),
    portfolioLine(parts.portfolioUrl.trim()),
    signOff(parts.outputType, parts.applicantName),
  ].join("\n\n");
}
