import { describe, expect, it } from "vitest";
import { extractBody, joinLetter, splitLetter } from "@/lib/letter/split";
import { assembleLetter } from "@/lib/letter/templates";

const BODY = "I rebuilt the dashboard in React. Load time fell by 40%.";
const URL = "https://alex.example.com";
const letter = (outputType: "email" | "cover_letter") =>
  assembleLetter({
    outputType,
    body: BODY,
    contactName: "Jane Doe",
    applicantName: "Alex Example",
    portfolioUrl: URL,
  });

const split = (text: string) => splitLetter(text, URL);

describe("splitLetter", () => {
  it("finds the body and the link of assembled emails and cover letters", () => {
    for (const type of ["email", "cover_letter"] as const) {
      const parts = split(letter(type))!;
      expect(parts.body).toBe(BODY);
      expect(parts.link).toMatch(/^If you'd like .* https:\/\/alex\.example\.com\.$/);
      expect(joinLetter(parts)).toBe(letter(type));
    }
  });

  it("finds the link however the sentence around it is worded, also in older letters", () => {
    for (const link of [`You can see my work at ${URL}.`, `${URL} has more, if you're curious.`]) {
      expect(split(`Hi Jane,\n\n${BODY}\n\n${link}\n\nThank you,\nAlex`)).toMatchObject({
        body: BODY,
        link,
        tail: "\n\nThank you,\nAlex",
      });
    }
  });

  it("allows a reworded greeting, extra paragraphs and Windows line endings", () => {
    const text = `Hello Jane!\r\n\r\nFirst paragraph.\r\n\r\nSecond one.\r\n\r\nMore at ${URL}.\r\n\r\nCheers,\r\nAlex`;
    expect(split(text)?.body).toBe("First paragraph.\n\nSecond one.");
  });

  it("goes by the portfolio's address, or by another one if that was changed", () => {
    const body = "I wrote https://react.example. More.";
    const signOff = "Thank you,\nAlex\nhttps://github.example/alex";
    const text = (link: string) => `Hi Jane,\n\n${body}\n\n${link}\n\n${signOff}`;
    expect(extractBody(text(`More at ${URL}.`), URL)).toBe(body);
    const changed = `Hi Jane,\n\n${BODY}\n\nMore at https://new.example.\n\nThank you,\nAlex`;
    expect(extractBody(changed, URL)).toBe(BODY);
  });

  it("returns null when the greeting, the link or the body is gone", () => {
    expect(split(BODY)).toBeNull();
    expect(split(`Hi Jane,\n\n${BODY}\n\nThank you,\nAlex`)).toBeNull();
    expect(split(`${BODY}\n\nMore at ${URL}.`)).toBeNull();
    expect(split(`Hi Jane,\n\nMore at ${URL}.`)).toBeNull();
    expect(extractBody(BODY, URL)).toBe("");
  });
});
