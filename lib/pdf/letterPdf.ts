import { PDFDocument, PDFString, rgb, StandardFonts, type PDFFont } from "pdf-lib";
import { toDrawable, wordsOf, wrapWords, type Segment, type Word } from "./layout";

export const PAGE_SIZES = { letter: [612, 792], a4: [595.28, 841.89] } as const;
/** 1-inch margins, 11 pt Helvetica (FR-35). */
export const PDF_STYLE = { margin: 72, fontSize: 11, lineHeight: 15.5 } as const;
const LINK_COLOR = rgb(0.05, 0.25, 0.6);
const TEXT_COLOR = rgb(0, 0, 0);

export type LetterPdfInput = {
  /** Emails only; shown at the top as "Subject: …". */
  subject: string | null;
  /** The letter as shown in the editor. */
  text: string;
  title: string;
  author: string;
  paper: keyof typeof PAGE_SIZES;
};

/**
 * Builds the letter PDF in the browser (FR-35, FR-37): plain layout, standard font, 1-inch
 * margins, and every URL in the text clickable (the portfolio link, FR-16).
 */
export async function buildLetterPdf(input: LetterPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(input.title);
  doc.setAuthor(input.author);
  doc.setCreator("Cover Letter AI");
  doc.setProducer("Cover Letter AI");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontOf = (s: Segment): PDFFont => (s.bold ? bold : regular);
  const canDraw = (char: string) => {
    try {
      regular.encodeText(char);
      return true;
    } catch {
      return false;
    }
  };
  const clean = (text: string) => toDrawable(text, canDraw);
  const measure = (s: Segment) => fontOf(s).widthOfTextAtSize(s.text, PDF_STYLE.fontSize);

  const [width, height] = PAGE_SIZES[input.paper];
  const { margin, fontSize, lineHeight } = PDF_STYLE;
  const maxWidth = width - 2 * margin;

  // Source lines: the subject, a blank line, then the letter line by line.
  const sourceLines: Word[][] = [];
  if (input.subject?.trim()) {
    sourceLines.push([
      [{ text: "Subject:", url: null, bold: true }],
      ...wordsOf(clean(input.subject)),
    ]);
    sourceLines.push([]);
  }
  for (const line of input.text.replace(/\r\n?/g, "\n").trim().split("\n")) {
    sourceLines.push(wordsOf(clean(line)));
  }

  let page = doc.addPage([width, height]);
  let y = height - margin - fontSize;
  for (const source of sourceLines) {
    for (const line of wrapWords(source, maxWidth, measure)) {
      if (y < margin) {
        page = doc.addPage([width, height]);
        y = height - margin - fontSize;
      }
      let x = margin;
      for (const segment of line) {
        const font = fontOf(segment);
        const w = measure(segment);
        page.drawText(segment.text, {
          x,
          y,
          size: fontSize,
          font,
          color: segment.url ? LINK_COLOR : TEXT_COLOR,
        });
        if (segment.url) {
          page.drawLine({
            start: { x, y: y - 1.5 },
            end: { x: x + w, y: y - 1.5 },
            thickness: 0.5,
            color: LINK_COLOR,
          });
          const link = doc.context.obj({
            Type: "Annot",
            Subtype: "Link",
            Rect: [x, y - 3, x + w, y + fontSize],
            Border: [0, 0, 0],
            A: { Type: "Action", S: "URI", URI: PDFString.of(segment.url) },
          });
          page.node.addAnnot(doc.context.register(link));
        }
        x += w;
      }
      y -= lineHeight;
    }
  }
  return doc.save();
}
