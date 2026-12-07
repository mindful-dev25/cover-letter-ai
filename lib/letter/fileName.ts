import type { OutputType } from "@/lib/schemas/draft";

const SUFFIX: Record<OutputType, string> = { cover_letter: "Cover Letter", email: "Email" };

// Characters Windows, macOS or browsers refuse in file names, plus control characters.
const UNSAFE = /[<>:"/\|?*\u0000-\u001f\u007f]/g;
const MAX_PART = 60;

function cleanPart(part: string | null | undefined): string {
  return (part ?? "")
    .replace(UNSAFE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, "")
    .slice(0, MAX_PART)
    .trim();
}

/**
 * `<Applicant name> - <Company> - <Role> - Cover Letter.pdf` (or `- Email.pdf`), with unknown
 * parts left out and unsafe characters removed (FR-36).
 */
export function letterFileName(parts: {
  applicantName: string | null;
  company: string | null;
  role: string | null;
  outputType: OutputType;
}): string {
  const names = [parts.applicantName, parts.company, parts.role].map(cleanPart).filter(Boolean);
  return `${[...names, SUFFIX[parts.outputType]].join(" - ")}.pdf`;
}
