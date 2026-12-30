import {
  currentVersion,
  type Draft,
  type DraftVersion,
  type HumanizeReview,
} from "@/lib/schemas/draft";
import { extractBody, replaceBody } from "./split";
import { assembleLetter } from "./templates";

const assemble = (draft: Draft, body: string) =>
  assembleLetter({
    outputType: draft.outputType,
    body,
    contactName: draft.contactName,
    applicantName: draft.applicantName,
    portfolioUrl: draft.portfolioUrl,
  });

/**
 * A humanized version of `source`: only the body changes (FR-21). Everything around it is kept
 * as it was, including hand edits to the greeting or sign-off.
 */
export function buildHumanizedVersion(
  draft: Draft,
  source: DraftVersion,
  body: string,
  documentId: string,
  review: HumanizeReview,
  now = new Date(),
): DraftVersion {
  return {
    id: crypto.randomUUID(),
    kind: "humanized",
    subject: source.subject,
    subjectOptions: source.subjectOptions,
    body,
    fullText: replaceBody(source.fullText, body) ?? assemble(draft, body),
    feedback: null,
    undetectableDocumentId: documentId,
    sourceVersionId: source.id,
    review,
    createdAt: now.toISOString(),
  };
}

/** Whether Claude wrote this version's subject, so the applicant didn't type it (FR-59). */
export const claudeWroteSubject = (draft: Draft, version: DraftVersion): boolean =>
  draft.versions.some(
    (v) =>
      (v.kind === "generated" || v.kind === "revised") &&
      [v.subject, ...(v.subjectOptions ?? [])].includes(version.subject),
  );

/** The version with a corrected subject, also in its place among the options (FR-59, FR-62). */
export const withSubject = (version: DraftVersion, subject: string): DraftVersion => ({
  ...version,
  subject,
  subjectOptions: version.subjectOptions?.map((s) => (s === version.subject ? subject : s)),
});

/**
 * Whether the text can hold facts the resume doesn't: the applicant gave feedback, or changed
 * the letter itself and not just its subject.
 */
export const applicantAddedFacts = (draft: Draft): boolean =>
  draft.versions.some((v) => {
    if (v.feedback) return true;
    if (v.kind !== "edited") return false;
    const source = draft.versions.find((s) => s.id === v.sourceVersionId);
    return v.fullText !== source?.fullText;
  });

/** A feedback revision of `source` (FR-29, FR-31). The letter is assembled again around it. */
export function buildRevisedVersion(
  draft: Draft,
  source: DraftVersion,
  letter: { subject: string | null; subjectOptions?: string[]; body: string },
  feedback: string,
  now = new Date(),
): DraftVersion {
  return {
    id: crypto.randomUUID(),
    kind: "revised",
    subject: draft.outputType === "email" ? letter.subject : null,
    subjectOptions: draft.outputType === "email" ? letter.subjectOptions : undefined,
    body: letter.body,
    fullText: assemble(draft, letter.body),
    feedback,
    undetectableDocumentId: null,
    sourceVersionId: source.id,
    createdAt: now.toISOString(),
  };
}

/**
 * A manual edit of `source` (FR-32, FR-33). The text is kept as typed; `body` is the part
 * between greeting and portfolio line, or "" if that structure was changed.
 */
export function buildEditedVersion(
  draft: Draft,
  source: DraftVersion,
  edit: { subject: string | null; fullText: string },
  now = new Date(),
): DraftVersion {
  return {
    id: crypto.randomUUID(),
    kind: "edited",
    subject: draft.outputType === "email" ? edit.subject : null,
    subjectOptions: source.subjectOptions,
    body: extractBody(edit.fullText),
    fullText: edit.fullText,
    feedback: null,
    undetectableDocumentId: null,
    sourceVersionId: source.id,
    createdAt: now.toISOString(),
  };
}

/** A copy of an older version that becomes the current one (FR-34). */
export function buildRestoredVersion(source: DraftVersion, now = new Date()): DraftVersion {
  return {
    ...source,
    id: crypto.randomUUID(),
    kind: "restored",
    feedback: null,
    undetectableDocumentId: null,
    review: undefined,
    sourceVersionId: source.id,
    createdAt: now.toISOString(),
  };
}

/**
 * Autosave rule (plan.md §2.8): while the newest version is the `edited` version this editing
 * session created, and it is still the current one, saves update it in place. Anything else
 * (a revision, humanizing, a restore, a reload) starts a new version.
 */
export function canUpdateInPlace(draft: Draft, versionId: string | null | undefined): boolean {
  const newest = draft.versions.at(-1);
  return Boolean(
    versionId &&
    newest &&
    newest.id === versionId &&
    newest.kind === "edited" &&
    draft.currentVersionId === versionId,
  );
}

/** Replaces the newest version (same id), for in-place autosaves. */
export function withUpdatedNewestVersion(draft: Draft, version: DraftVersion): Draft {
  return {
    ...draft,
    versions: [...draft.versions.slice(0, -1), version],
    currentVersionId: version.id,
    updatedAt: version.createdAt,
  };
}

/** Adds a version and makes it the current one. */
export function withNewVersion(draft: Draft, version: DraftVersion): Draft {
  return {
    ...draft,
    versions: [...draft.versions, version],
    currentVersionId: version.id,
    updatedAt: version.createdAt,
  };
}

/**
 * The two sides of the *Claude original* / *Humanized* switch (FR-26) for the current version:
 * a humanized current version and its source, or the current version and its newest humanized
 * version. Either side is null when it doesn't exist.
 */
export function humanizePair(draft: Draft): {
  original: DraftVersion | null;
  humanized: DraftVersion | null;
} {
  const current = currentVersion(draft);
  if (current.kind === "humanized") {
    const source = draft.versions.find((v) => v.id === current.sourceVersionId) ?? null;
    return { original: source, humanized: current };
  }
  const humanized =
    draft.versions.findLast((v) => v.kind === "humanized" && v.sourceVersionId === current.id) ??
    null;
  return { original: current, humanized };
}

/** The version on screen for a switch position: falls back to whichever side exists. */
export function shownVersion(draft: Draft, view: "original" | "humanized"): DraftVersion {
  const pair = humanizePair(draft);
  return (
    (view === "humanized" ? pair.humanized : pair.original) ??
    pair.original ??
    pair.humanized ??
    currentVersion(draft)
  );
}
