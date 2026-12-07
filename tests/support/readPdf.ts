import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// pdf.js reads the standard fonts' metrics from here when run in Node (tests run from the
// project folder, under both Vitest and Playwright).
const fontsDir = path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts");
const standardFontDataUrl = `${fontsDir.split(path.sep).join("/")}/`;

export type ReadPdf = {
  pages: Array<{ width: number; height: number; text: string; links: string[] }>;
  title: string | undefined;
};

/** Reads a PDF with pdf.js the way a viewer would: text per page, page sizes and link targets. */
export async function readPdf(bytes: Uint8Array): Promise<ReadPdf> {
  const task = getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl,
  });
  const pdf = await task.promise;
  const pages: ReadPdf["pages"] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const [, , width, height] = page.view as [number, number, number, number];
    const content = await page.getTextContent();
    let text = "";
    for (const item of content.items) {
      if (!("str" in item)) continue;
      text += item.str + (item.hasEOL ? "\n" : "");
    }
    const annotations = (await page.getAnnotations()) as Array<{ subtype: string; url?: string }>;
    pages.push({
      width,
      height,
      text,
      links: annotations.filter((a) => a.subtype === "Link" && a.url).map((a) => a.url!),
    });
  }
  const meta = (await pdf.getMetadata()).info as { Title?: string };
  await task.destroy();
  return { pages, title: meta.Title };
}
