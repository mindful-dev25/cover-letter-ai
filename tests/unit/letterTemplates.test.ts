import { describe, expect, it } from "vitest";
import { assembleLetter, firstName, greeting, LINK, portfolioLine } from "@/lib/letter/templates";

const base = {
  body: "I rebuilt Brightpath's dashboard in React. It now loads 40% faster.",
  applicantName: "Alex Example",
  portfolioUrl: "https://alex.example.com",
  linkLine: "There's more of my work at {link}.",
};

describe("letter templates", () => {
  it("puts the exact address into Claude's sentence, or into the app's own (FR-16)", () => {
    const url = "https://alex.example.com/$&";
    expect(portfolioLine(url, `Until then, ${LINK} has more.`)).toBe(
      `Until then, ${url} has more.`,
    );
    for (const none of [undefined, null, ""]) {
      expect(portfolioLine(url, none)).toBe(
        `If you'd like to see more of my work, it's at ${url}.`,
      );
    }
  });

  it("builds the email format (FR-17)", () => {
    expect(assembleLetter({ ...base, outputType: "email", contactName: "Ms. Jane Doe" })).toBe(
      [
        "Hi Jane,",
        base.body,
        "There's more of my work at https://alex.example.com.",
        "Thank you,\nAlex Example",
      ].join("\n\n"),
    );
    expect(greeting("email", null)).toBe("Hi Hiring Team,");
    expect(greeting("email", "  ")).toBe("Hi Hiring Team,");
  });

  it("builds the cover letter format (FR-18)", () => {
    const letter = assembleLetter({ ...base, outputType: "cover_letter", contactName: null });
    expect(letter).toBe(
      [
        "Dear Hiring Manager,",
        base.body,
        "There's more of my work at https://alex.example.com.",
        "Sincerely,\nAlex Example",
      ].join("\n\n"),
    );
    expect(greeting("cover_letter", "Jane Doe")).toBe("Dear Jane Doe,");
    expect(letter).not.toMatch(/Subject/);
  });

  it("takes the first name and drops titles", () => {
    expect(firstName("Dr. Sam Lee")).toBe("Sam");
    expect(firstName("Priya")).toBe("Priya");
    expect(firstName("")).toBeNull();
    expect(firstName(undefined)).toBeNull();
  });
});
