import { describe, expect, it } from "vitest";
import { buildHumanizedVersion, humanizePair, withNewVersion } from "@/lib/letter/versions";
import { DEFAULT_HUMANIZE, type Draft, type DraftVersion } from "@/lib/schemas/draft";

const createdAt = "2026-12-04T10:00:00.000Z";
const generated: DraftVersion = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "generated",
  subject: "Application for Frontend Engineer – Acme",
  body: "Claude body one. Claude body two.",
  fullText: "Hi Jane,\n\nClaude body one. Claude body two.\n\n…",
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

describe("buildHumanizedVersion", () => {
  it("replaces only the body and keeps the subject, greeting, link and sign-off (FR-21)", () => {
    const now = new Date("2026-12-04T10:01:00.000Z");
    const version = buildHumanizedVersion(draft, generated, "Human one. Human two.", "doc-1", now);
    expect(version).toMatchObject({
      kind: "humanized",
      subject: generated.subject,
      body: "Human one. Human two.",
      undetectableDocumentId: "doc-1",
      sourceVersionId: generated.id,
      feedback: null,
      createdAt: now.toISOString(),
    });
    expect(version.fullText).toBe(
      "Hi Jane,\n\nHuman one. Human two.\n\nYou can see my work at https://alex.example.com.\n\nThank you,\nAlex Example",
    );
  });
});

describe("humanizePair (FR-26)", () => {
  it("has no humanized side before humanizing", () => {
    expect(humanizePair(draft)).toEqual({ original: generated, humanized: null });
  });

  it("pairs a humanized current version with its source", () => {
    const humanized = buildHumanizedVersion(draft, generated, "Human one. Human two.", "doc-1");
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
