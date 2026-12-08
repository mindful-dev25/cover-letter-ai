// Generates the PDF fixtures used by the end-to-end tests. Run: node tests/fixtures/generate-pdfs.mjs
// The people and companies are made up.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";

const dir = path.dirname(fileURLToPath(import.meta.url));

const RESUMES = {
  "resume-frontend.pdf": [
    [
      "Alex Example",
      "Frontend Engineer - alex@example.com - alex.example.com",
      "",
      "EXPERIENCE",
      "Senior Frontend Engineer, Brightpath Labs (2021 - present)",
      "- Led the rebuild of the customer dashboard in React and TypeScript.",
      "- Cut page load time by 40% with code splitting and image optimization.",
      "Frontend Developer, Northwind Studio (2018 - 2021)",
      "- Built an accessible component library used by 12 product teams.",
    ],
    ["SKILLS", "React, TypeScript, Next.js, Tailwind CSS, Testing Library, Playwright"],
  ],
  "resume-backend.pdf": [
    [
      "Alex Example",
      "Backend Engineer",
      "",
      "EXPERIENCE",
      "Backend Engineer, Ledgerly (2020 - present)",
      "- Designed a Node.js payments API handling 2 million requests per day.",
      "- Moved batch jobs to a queue-based system, cutting failures by 70%.",
      "SKILLS",
      "Node.js, PostgreSQL, Redis, AWS, Docker",
    ],
  ],
  "resume-design.pdf": [
    [
      "Alex Example",
      "Product Designer - Portfolio",
      "",
      "EXPERIENCE",
      "Product Designer, Fieldnote (2019 - present)",
      "- Redesigned onboarding, raising activation from 31% to 48%.",
      "- Ran 40+ usability sessions and turned findings into a design system.",
      "SKILLS",
      "Figma, prototyping, user research, design systems",
    ],
  ],
};

/** Links attached to text on the first page, as a PDF from a word processor would have. */
const LINKS = {
  "resume-design.pdf": [{ line: 1, url: "https://alex-designs.example.com/" }],
};

async function textPdf(pages, links = []) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pages.forEach((lines, n) => {
    const page = doc.addPage([612, 792]);
    lines.forEach((line, i) => {
      page.drawText(line, { x: 72, y: 720 - i * 18, size: 11, font, color: rgb(0, 0, 0) });
    });
    if (n > 0 || links.length === 0) return;
    const annots = links.map(({ line, url }) =>
      doc.context.register(
        doc.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [72, 716 - line * 18, 300, 732 - line * 18],
          Border: [0, 0, 0],
          A: { Type: "Action", S: "URI", URI: PDFString.of(url) },
        }),
      ),
    );
    page.node.set(PDFName.of("Annots"), doc.context.obj(annots));
  });
  return doc.save({ useObjectStreams: false });
}

/** A "scanned" resume: only shapes, no text layer. */
async function imageOnlyPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  for (let i = 0; i < 12; i++) {
    page.drawRectangle({
      x: 72,
      y: 700 - i * 24,
      width: 300 + (i % 3) * 60,
      height: 10,
      color: rgb(0.2, 0.2, 0.2),
    });
  }
  return doc.save({ useObjectStreams: false });
}

for (const [name, pages] of Object.entries(RESUMES)) {
  writeFileSync(path.join(dir, name), await textPdf(pages, LINKS[name]));
}
writeFileSync(path.join(dir, "scanned.pdf"), await imageOnlyPdf());
console.log("Wrote PDF fixtures to", dir);
