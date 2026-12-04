"use client";

import { RESUME_LIMITS } from "@/lib/schemas/resume";
import { normalizeResumeText, pageItemsToText, type PdfTextItem } from "./normalizeText";

/** Served from public/ (copied there by scripts/copy-pdf-worker.mjs on npm install). */
const WORKER_URL = "/pdf.worker.min.mjs";

export class PdfExtractError extends Error {
  constructor(
    message: string,
    readonly code: "not_pdf" | "too_large" | "unreadable" | "no_text" | "password",
  ) {
    super(message);
    this.name = "PdfExtractError";
  }
}

/** Checks type and size before reading the file (FR-7). */
export function checkPdfFile(file: File): PdfExtractError | null {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return new PdfExtractError("Only PDF files are supported.", "not_pdf");
  if (file.size > RESUME_LIMITS.maxFileBytes) {
    return new PdfExtractError("This PDF is larger than 5 MB.", "too_large");
  }
  return null;
}

/**
 * Extracts the text of a PDF in the browser with pdf.js (FR-6). The file never leaves the
 * browser; only the returned text is sent to the server.
 */
export async function extractPdfText(file: File): Promise<string> {
  const problem = checkPdfFile(file);
  if (problem) throw problem;

  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = WORKER_URL;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc;
  try {
    doc = await task.promise;
  } catch (error) {
    await task.destroy();
    if ((error as { name?: string })?.name === "PasswordException") {
      throw new PdfExtractError("This PDF is password-protected.", "password");
    }
    throw new PdfExtractError("This file could not be read as a PDF.", "unreadable");
  }

  try {
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      pages.push(pageItemsToText(content.items as PdfTextItem[]));
      page.cleanup();
    }
    const text = normalizeResumeText(pages);
    if (text.length < RESUME_LIMITS.minTextChars) {
      throw new PdfExtractError(
        "No text found in this PDF. It may be a scanned image; scanned PDFs aren't supported.",
        "no_text",
      );
    }
    return text.slice(0, RESUME_LIMITS.maxTextChars);
  } finally {
    await task.destroy();
  }
}
