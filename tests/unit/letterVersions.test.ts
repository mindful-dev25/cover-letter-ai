import { describe, expect, it } from "vitest";
import {
  applicantAddedFacts,
  buildEditedVersion,
  buildHumanizedVersion,
  buildRestoredVersion,
  buildRevisedVersion,
  canUpdateInPlace,
  claudesLinkLine,
  claudeWroteSubject,
  humanizePair,
  shownVersion,
  withNewVersion,
  withSubject,
  withUpdatedNewestVersion,
} from "@/lib/letter/versions";
import { DEFAULT_HUMANIZE, type Draft, type DraftVersion } from "@/lib/schemas/draft";

const createdAt = "2026-12-04T10:00:00.000Z";
const generated: DraftVersion = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "generated",
  subject: "Application for Frontend Engineer – Acme",
  body: "Claude body one. Claude body two.",
  fullText:
    "Hi Jane,\n\nClaude body one. Claude body two.\n\nYou can see my work at https://alex.example.com.\n\nThank you,\nAlex Example",
  feedback: null,
  undetectableDocumentId: null,
  sourceVersionId: null,
  createdAt,
};
const draft: Draft = {
  id: "22222222-2222-4222-8222-222222222222",
  resumeId: null,
  resumeLabel: "Frontend",
  applicantName: "Alex Example",
  portfolioUrl: "https://alex.example.com",
  questions: [],
  jobDescription: "…",
  company: "Acme",
  role: "Frontend Engineer",
  contactName: "Jane Doe",
  outputType: "email",
  model: "claude-opus-5-5",
  humanize: { ...DEFAULT_HUMANIZE, enabled: true },
  currentVersionId: generated.id,
  versions: [generated],
  createdAt,
  updatedAt: createdAt,
};

const review = { rawText: "Human won. Human two.", fixes: [] };

describe("buildHumanizedVersion", () => {
  it("replaces only the body and keeps the subject, greeting, link and sign-off (FR-21)", () => {
    const now = new Date("2026-12-04T10:01:00.000Z");
    const version = buildHumanizedVersion(
      draft,
      generated,
      { body: "Human one. Human two.", linkLine: null },
      "doc-1",
      review,
      now,
    );
    expect(version).toMatchObject({
      kind: "humanized",
      subject: generated.subject,
      body: "Human one. Human two.",
      undetectableDocumentId: "doc-1",
      sourceVersionId: generated.id,
      feedback: null,
      review,
      createdAt: now.toISOString(),
    });
    expect(version.fullText).toBe(
      "Hi Jane,\n\nHuman one. Human two.\n\nYou can see my work at https://alex.example.com.\n\nThank you,\nAlex Example",
    );
  });
});

describe("the sentence with the link (FR-16)", () => {
  const humanize = (source: DraftVersion, linkLine: string | null) =>
    buildHumanizedVersion(draft, source, { body: "Human one.", linkLine }, "doc-1", review);
  const typed = buildEditedVersion(draft, generated, {
    subject: null,
    fullText: generated.fullText.replace("You can see my work at", "Do visit"),
  });

  it("is replaced when the review wrote a new one, with the address put back in", () => {
    expect(humanize(generated, "It goes on at {link}.").fullText).toBe(
      "Hi Jane,\n\nHuman one.\n\nIt goes on at https://alex.example.com.\n\nThank you,\nAlex Example",
    );
    expect(humanize(typed, null).fullText).toContain("\n\nDo visit https://alex.example.com.\n\n");
  });

  it("is Claude's until the applicant changes it", () => {
    expect(claudesLinkLine(draft, generated)).toBe("You can see my work at {link}.");
    const edited = buildEditedVersion(draft, generated, {
      subject: null,
      fullText: generated.fullText.replace("Claude body one.", "My own words."),
    });
    expect(claudesLinkLine(withNewVersion(draft, edited), edited)).toMatch(/\{link\}/);
    expect(claudesLinkLine(withNewVersion(draft, typed), typed)).toBeNull();
    expect(claudesLinkLine(draft, { ...generated, fullText: "No letter" })).toBeNull();
  });
});

describe("humanizePair (FR-26)", () => {
  it("has no humanized side before humanizing", () => {
    expect(humanizePair(draft)).toEqual({ original: generated, humanized: null });
  });

  it("pairs a humanized current version with its source", () => {
    const humanized = buildHumanizedVersion(
      draft,
      generated,
      { body: "Human one. Human two.", linkLine: null },
      "doc-1",
      review,
    );
    const updated = withNewVersion(draft, humanized);
    expect(updated.currentVersionId).toBe(humanized.id);
    expect(updated.updatedAt).toBe(humanized.createdAt);
    expect(humanizePair(updated)).toEqual({ original: generated, humanized });
    // Switching the current version back to the original still finds its humanized version.
    expect(humanizePair({ ...updated, currentVersionId: generated.id })).toEqual({
      original: generated,
      humanized,
    });
  });
});

describe("revised, edited and restored versions", () => {
  it("assembles a revision around the new body and keeps the feedback (FR-29, FR-31)", () => {
    const revised = buildRevisedVersion(
      draft,
      generated,
      {
        subject: "New subject",
        body: "Revised one. Revised two.",
        linkLine: "More of it is at {link}.",
      },
      "less formal",
    );
    expect(revised).toMatchObject({
      kind: "revised",
      subject: "New subject",
      feedback: "less formal",
      sourceVersionId: generated.id,
    });
    expect(revised.fullText).toContain(
      "Hi Jane,\n\nRevised one. Revised two.\n\nMore of it is at https://alex.example.com.\n\n",
    );
  });

  it("keeps a manual edit as typed and finds its body (FR-32)", () => {
    const fullText = generated.fullText.replace("Thank you,", "Best,");
    const edited = buildEditedVersion(draft, generated, { subject: "Edited", fullText });
    expect(edited).toMatchObject({
      kind: "edited",
      subject: "Edited",
      fullText,
      body: generated.body,
      sourceVersionId: generated.id,
    });
    const coverLetter = { ...draft, outputType: "cover_letter" as const };
    expect(
      buildEditedVersion(coverLetter, generated, { subject: "x", fullText }).subject,
    ).toBeNull();
    expect(
      buildEditedVersion(draft, generated, { subject: "x", fullText: "Just text." }).body,
    ).toBe("");
  });

  it("restores a copy with a new id (FR-34)", () => {
    const restored = buildRestoredVersion(generated);
    expect(restored).toMatchObject({
      kind: "restored",
      fullText: generated.fullText,
      subject: generated.subject,
      sourceVersionId: generated.id,
    });
    expect(restored.id).not.toBe(generated.id);
  });
});

describe("canUpdateInPlace (autosave rule, plan.md §2.8)", () => {
  const edited = buildEditedVersion(draft, generated, {
    subject: "s",
    fullText: generated.fullText,
  });
  const withEdit = withNewVersion(draft, edited);

  it("updates the session's edit while it is the newest and current version", () => {
    expect(canUpdateInPlace(withEdit, edited.id)).toBe(true);
    const updated = withUpdatedNewestVersion(withEdit, { ...edited, fullText: "changed" });
    expect(updated.versions).toHaveLength(2);
    expect(updated.versions[1]?.fullText).toBe("changed");
  });

  it("starts a new version otherwise", () => {
    expect(canUpdateInPlace(withEdit, null)).toBe(false);
    expect(canUpdateInPlace(withEdit, generated.id)).toBe(false);
    const revised = buildRevisedVersion(
      draft,
      edited,
      { subject: "s", body: "a. b.", linkLine: null },
      "f",
    );
    expect(canUpdateInPlace(withNewVersion(withEdit, revised), edited.id)).toBe(false);
    expect(canUpdateInPlace({ ...withEdit, currentVersionId: generated.id }, edited.id)).toBe(
      false,
    );
  });
});

describe("shownVersion", () => {
  it("shows the chosen side of the switch, or whichever exists", () => {
    expect(shownVersion(draft, "humanized")).toBe(generated);
    const humanized = buildHumanizedVersion(
      draft,
      generated,
      { body: "Human one. Human two.", linkLine: null },
      "doc-1",
      review,
    );
    const updated = withNewVersion(draft, humanized);
    expect(shownVersion(updated, "humanized")).toBe(humanized);
    expect(shownVersion(updated, "original")).toBe(generated);
  });
});

describe("subject options (FR-62)", () => {
  const base = { ...generated, subject: "One", subjectOptions: ["One", "Two"] };
  const email = { ...draft, versions: [base] };
  const edited = (subject: string, fullText = base.fullText) =>
    buildEditedVersion(email, base, { subject, fullText });

  it("stay with humanized and edited versions, and a corrected subject takes its place", () => {
    expect(edited("Two").subjectOptions).toEqual(["One", "Two"]);
    expect(
      buildHumanizedVersion(email, base, { body: "B.", linkLine: null }, "d", review)
        .subjectOptions,
    ).toEqual(["One", "Two"]);
    expect(withSubject(base, "Won")).toMatchObject({
      subject: "Won",
      subjectOptions: ["Won", "Two"],
    });
  });

  it("count as Claude's own subject, and picking one adds no facts", () => {
    const picked = withNewVersion(email, edited("Two"));
    expect(claudeWroteSubject(picked, picked.versions[1]!)).toBe(true);
    expect(applicantAddedFacts(picked)).toBe(false);
    const typed = withNewVersion(email, edited("Hello", `${base.fullText} PS`));
    expect(claudeWroteSubject(typed, typed.versions[1]!)).toBe(false);
    expect(applicantAddedFacts(typed)).toBe(true);
    const revised = buildRevisedVersion(
      email,
      base,
      { subject: "One", body: "B.", linkLine: null },
      "Shorter",
    );
    expect(applicantAddedFacts(withNewVersion(email, revised))).toBe(true);
  });
});
