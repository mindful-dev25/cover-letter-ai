import { describe, expect, it } from "vitest";
import { splitQuestions } from "@/components/generator/splitQuestions";

describe("splitQuestions (FR-52)", () => {
  it("keeps one question as it is", () => {
    expect(splitQuestions("  Why Acme? (max 100 words) ")).toEqual(["Why Acme? (max 100 words)"]);
  });

  it("splits a pasted list, dropping bullets, numbers and blank lines", () => {
    expect(
      splitQuestions("1. Why Acme?\r\n2) Why now?\n\n- Notice period?\n• 3 strengths of yours?"),
    ).toEqual(["Why Acme?", "Why now?", "Notice period?", "3 strengths of yours?"]);
  });

  it("keeps a limit on its own line with its question", () => {
    expect(splitQuestions("Why Acme?\n(max 100 words)\nWhy now?")).toEqual([
      "Why Acme? (max 100 words)",
      "Why now?",
    ]);
  });

  it("joins a question that was wrapped when it was copied", () => {
    expect(splitQuestions("Which project are you\nmost proud of?\nWhy Acme?")).toEqual([
      "Which project are you most proud of?",
      "Why Acme?",
    ]);
  });

  it("splits questions typed in lowercase", () => {
    expect(splitQuestions("why acme?\nwhat is your notice period?")).toEqual([
      "why acme?",
      "what is your notice period?",
    ]);
  });

  it("finds nothing in blank text", () => {
    expect(splitQuestions(" \n - \n")).toEqual([]);
  });
});
