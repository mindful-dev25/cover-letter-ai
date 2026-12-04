import { describe, expect, it } from "vitest";
import { extractBody, replaceBody, splitLetter } from "@/lib/letter/split";
import { assembleLetter } from "@/lib/letter/templates";

const BODY = "I rebuilt the dashboard in React. Load time fell by 40%.";
const letter = (outputType: "email" | "cover_letter") =>
  assembleLetter({
    outputType,
    body: BODY,
    contactName: "Jane Doe",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
  });

describe("splitLetter", () => {
  it("finds the body of assembled emails and cover letters", () => {
    for (const type of ["email", "cover_letter"] as const) {
      const parts = splitLetter(letter(type));
      expect(parts?.body).toBe(BODY);
      expect(`${parts?.head}${parts?.body}${parts?.tail}`).toBe(letter(type));
    }
  });

  it("allows a reworded greeting, extra paragraphs and Windows line endings", () => {
    const text =
      "Hello Jane!\r\n\r\nFirst paragraph.\r\n\r\nSecond one.\r\n\r\nYou can see my work at https://x.dev.\r\n\r\nCheers,\r\nAlex";
    expect(splitLetter(text)?.body).toBe("First paragraph.\n\nSecond one.");
  });

  it("uses the last portfolio line", () => {
    const text =
      "Hi Jane,\n\nYou can see my work at the top. More.\n\nYou can see my work at https://x.dev.\n\nThank you,\nAlex";
    expect(extractBody(text)).toBe("You can see my work at the top. More.");
  });

  it("returns null when the greeting, the portfolio line or the body is gone", () => {
    expect(splitLetter(BODY)).toBeNull();
    expect(splitLetter(`Hi Jane,\n\n${BODY}\n\nThank you,\nAlex`)).toBeNull();
    expect(splitLetter(`${BODY}\n\nYou can see my work at https://x.dev.`)).toBeNull();
    expect(splitLetter("Hi Jane,\n\nYou can see my work at https://x.dev.")).toBeNull();
    expect(extractBody(BODY)).toBe("");
  });
});

describe("replaceBody", () => {
  it("keeps hand edits around the body", () => {
    const edited = letter("email").replace("Thank you,", "Best wishes,");
    expect(replaceBody(edited, "New body.")).toBe(
      "Hi Jane,\n\nNew body.\n\nYou can see my work at https://alex.example.com.\n\nBest wishes,\nAlex Example",
    );
    expect(replaceBody(BODY, "New body.")).toBeNull();
  });
});
