/** One text run from pdf.js `getTextContent()` (marked-content items have no `str`). */
export type PdfTextItem = { str?: string; hasEOL?: boolean };

/** Turns one page's text runs into lines. */
export function pageItemsToText(items: readonly PdfTextItem[]): string {
  let text = "";
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    text += item.str;
    if (item.hasEOL) text += "\n";
  }
  return text;
}

/**
 * Cleans extracted text: unifies spaces and line breaks, trims each line, removes runs of
 * blank lines, and keeps one blank line between pages.
 */
export function normalizeResumeText(pages: readonly string[]): string {
  return pages
    .map((page) =>
      page
        .replace(/\r\n?/g, "\n")
        .replace(/[  -​ 　\t]/g, " ")
        .replace(/­/g, "") // soft hyphens
        .split("\n")
        .map((line) => line.replace(/ {2,}/g, " ").trim())
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim(),
    )
    .filter((page) => page.length > 0)
    .join("\n\n");
}
