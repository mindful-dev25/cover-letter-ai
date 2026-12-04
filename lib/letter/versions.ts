import { currentVersion, type Draft, type DraftVersion } from "@/lib/schemas/draft";
import { assembleLetter } from "./templates";

/**
 * A humanized version of `source`: only the body changes; the subject is kept and the
 * greeting, portfolio line and sign-off are assembled again from the draft (FR-21).
 */
export function buildHumanizedVersion(
  draft: Draft,
  source: DraftVersion,
  body: string,
  documentId: string,
  now = new Date(),
): DraftVersion {
  return {
    id: crypto.randomUUID(),
    kind: "humanized",
    subject: source.subject,
    body,
    fullText: assembleLetter({
      outputType: draft.outputType,
      body,
      contactName: draft.contactName,
      applicantName: draft.applicantName,
      portfolioUrl: draft.portfolioUrl,
    }),
    feedback: null,
    undetectableDocumentId: documentId,
    sourceVersionId: source.id,
    createdAt: now.toISOString(),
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
