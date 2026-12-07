import { z } from "./zod";

/** Limits shared by the browser and the server (FR-7, FR-8, NFR-5). */
export const RESUME_LIMITS = {
  maxFileBytes: 5 * 1024 * 1024,
  minTextChars: 50,
  maxTextChars: 50_000,
  maxLabelChars: 100,
  maxNameChars: 100,
  maxFileNameChars: 255,
  maxUrlChars: 500,
} as const;

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.includes(".");
  } catch {
    return false;
  }
}

const label = z
  .string()
  .trim()
  .min(1, "Enter a label.")
  .max(
    RESUME_LIMITS.maxLabelChars,
    `Keep the label under ${RESUME_LIMITS.maxLabelChars} characters.`,
  );

const applicantName = z
  .string()
  .trim()
  .min(1, "Enter the name to sign letters with.")
  .max(RESUME_LIMITS.maxNameChars, `Keep the name under ${RESUME_LIMITS.maxNameChars} characters.`);

const portfolioUrl = z
  .string()
  .trim()
  .min(1, "Enter your portfolio URL.")
  .max(RESUME_LIMITS.maxUrlChars, "This URL is too long.")
  .refine(isHttpUrl, "Enter a full web address starting with http:// or https://.");

const extractedText = z
  .string()
  .trim()
  .min(RESUME_LIMITS.minTextChars, "The resume text is too short to be useful.")
  .max(
    RESUME_LIMITS.maxTextChars,
    `The resume text is longer than ${RESUME_LIMITS.maxTextChars.toLocaleString("en-US")} characters.`,
  );

const fileName = z
  .string()
  .trim()
  .min(1)
  .max(RESUME_LIMITS.maxFileNameChars)
  .refine((n) => n.toLowerCase().endsWith(".pdf"), "Only PDF files are supported.");

/** What the browser sends to create a resume. The PDF itself is never sent (FR-6). */
export const ResumeCreateSchema = z.strictObject({
  label,
  fileName,
  extractedText,
  applicantName,
  portfolioUrl,
});
export type ResumeCreate = z.infer<typeof ResumeCreateSchema>;

/** Editable fields (FR-10, FR-12). The file name is fixed once uploaded. */
export const ResumeUpdateSchema = z
  .strictObject({ label, extractedText, applicantName, portfolioUrl })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type ResumeUpdate = z.infer<typeof ResumeUpdateSchema>;

/** A stored resume (requirements §6). */
export const ResumeSchema = ResumeCreateSchema.extend({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Resume = z.infer<typeof ResumeSchema>;
