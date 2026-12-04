import { describe, expect, it } from "vitest";
import { normalizeResumeText, pageItemsToText } from "@/lib/pdf/normalizeText";

describe("pageItemsToText", () => {
  it("joins runs and breaks lines at end-of-line markers", () => {
    const items = [
      { str: "Alex", hasEOL: false },
      { str: " ", hasEOL: false },
      { str: "Example", hasEOL: true },
      { hasEOL: false }, // marked-content item without text
      { str: "Engineer", hasEOL: true },
    ];
    expect(pageItemsToText(items)).toBe("Alex Example\nEngineer\n");
  });
});

describe("normalizeResumeText", () => {
  it("cleans spaces, blank lines and soft hyphens, and separates pages", () => {
    const pages = [
      "  Alex  Example  \r\n\n\n\nFront­end\tEngineer \n",
      "   \n  ",
      "SKILLS\nReact,  TypeScript",
    ];
    expect(normalizeResumeText(pages)).toBe(
      "Alex Example\n\nFrontend Engineer\n\nSKILLS\nReact, TypeScript",
    );
  });

  it("returns an empty string when there is no text (scanned PDF)", () => {
    expect(normalizeResumeText(["", "  \n "])).toBe("");
  });
});
