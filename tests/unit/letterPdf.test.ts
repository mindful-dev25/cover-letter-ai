// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildLetterPdf, PAGE_SIZES } from "@/lib/pdf/letterPdf";
import { readPdf } from "../support/readPdf";

const TEXT = [
  "Hi Jane,",
  "I led the rebuild of Brightpath Labs’ customer dashboard in React – cutting load time by 40%.",
  "You can see my work at https://alex.example.com.",
  "Thank you,\nAlex Example",
].join("\n\n");

describe("buildLetterPdf", () => {
  it("writes the subject, the letter and a clickable portfolio link (FR-35)", async () => {
    const pdf = await readPdf(
      await buildLetterPdf({
        subject: "Application for Senior Frontend Engineer – Acme",
        text: TEXT,
        title: "Alex Example - Acme - Email",
        author: "Alex Example",
        paper: "letter",
      }),
    );
    expect(pdf.pages).toHaveLength(1);
    expect(pdf.pages[0]).toMatchObject({ width: 612, height: 792 });
    const text = pdf.pages[0]!.text;
    expect(text).toContain("Subject: Application for Senior Frontend Engineer – Acme");
    expect(text).toContain("Hi Jane,");
    expect(text).toContain("Brightpath Labs’ customer dashboard");
    expect(text).toContain("You can see my work at https://alex.example.com.");
    expect(text).toContain("Alex Example");
    expect(text.indexOf("Subject:")).toBeLessThan(text.indexOf("Hi Jane,"));
    // pdf.js adds a trailing slash when it reads the link back.
    expect(pdf.pages[0]!.links).toEqual([
      expect.stringMatching(/^https:\/\/alex\.example\.com\/?$/),
    ]);
    expect(pdf.title).toBe("Alex Example - Acme - Email");
  });

  it("uses A4 when asked and leaves out the subject for cover letters", async () => {
    const pdf = await readPdf(
      await buildLetterPdf({ subject: null, text: TEXT, title: "t", author: "a", paper: "a4" }),
    );
    expect(pdf.pages[0]!.width).toBeCloseTo(PAGE_SIZES.a4[0]);
    expect(pdf.pages[0]!.height).toBeCloseTo(PAGE_SIZES.a4[1]);
    expect(pdf.pages[0]!.text).not.toContain("Subject:");
  });

  it("wraps long text onto more pages and draws unsupported characters safely", async () => {
    const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1} with some words.`).join(
      "\n\n",
    );
    const pdf = await readPdf(
      await buildLetterPdf({
        subject: null,
        text: `Dear Paweł Nowak 😀,\n\n${long}`,
        title: "t",
        author: "a",
        paper: "letter",
      }),
    );
    expect(pdf.pages.length).toBeGreaterThan(1);
    expect(pdf.pages[0]!.text).toContain("Dear Pawe? Nowak ?,");
    expect(pdf.pages.at(-1)!.text).toContain("Paragraph 60 with some words.");
  });
});
