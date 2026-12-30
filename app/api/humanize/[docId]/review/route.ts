import { modelOf } from "@/lib/claude/models";
import { toClaudeError } from "@/lib/claude/errors";
import { humanizedMaxWords } from "@/lib/claude/output";
import { reviewHumanized, type Review } from "@/lib/claude/reviewHumanized";
import { CLAUDE_SETTINGS } from "@/lib/claude/structured";
import { jsonError } from "@/lib/http/errors";
import { withErrors } from "@/lib/http/handler";
import { parseJsonBody, requireViewer } from "@/lib/http/route";
import { extractBody } from "@/lib/letter/split";
import {
  applicantAddedFacts,
  buildHumanizedVersion,
  claudesLinkLine,
  claudeWroteSubject,
  withNewVersion,
  withSubject,
} from "@/lib/letter/versions";
import { draftRepoFor } from "@/lib/repos/drafts";
import { resumeRepoFor } from "@/lib/repos/resumes";
import { HumanizeRequestSchema, type HumanizeReviewed } from "@/lib/schemas/draft";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { normalizeHumanizedBody } from "@/lib/undetectable/options";
import { isDocumentId, undetectableErrorResponse } from "@/lib/undetectable/route";

/**
 * POST /api/humanize/:docId/review — reviews a finished text (FR-59) and saves it as a
 * `humanized` version of `versionId` (body replaced, the rest kept), the draft's current
 * version. Claude compares it with the body that was sent, the resume and the job description,
 * and rewrites only sentences that went wrong. It also looks at whether the sentence with the
 * portfolio link still fits, and for emails at the subject.
 *
 * A request of its own, so the review has the whole function time for itself, and a review that
 * failed can be repeated without humanizing (and paying) again. When the text can't be saved
 * (`review_rejected`) nothing is stored and the Claude draft stays. Asking again about a
 * reviewed document returns the same version. Doesn't count toward the daily limit (FR-44).
 */
export const POST = withErrors(
  async (request: Request, ctx: RouteContext<"/api/humanize/[docId]/review">) => {
    const started = Date.now();
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { docId } = await ctx.params;
    if (!isDocumentId(docId)) {
      return jsonError(400, "invalid_request", "The review request is not valid.");
    }
    const parsed = await parseJsonBody(request, HumanizeRequestSchema);
    if (!parsed.ok) return parsed.response;
    const { draftId, versionId } = parsed.data;

    const repo = draftRepoFor(auth.viewer);
    const draft = await repo.get(draftId);
    const source = draft?.versions.find((v) => v.id === versionId);
    if (!draft || !source) {
      return jsonError(404, "not_found", "This draft or version no longer exists.");
    }
    const done = (d: typeof draft) => Response.json({ draft: d } satisfies HumanizeReviewed);
    if (draft.versions.some((v) => v.undetectableDocumentId === docId)) return done(draft);

    let output: string | null;
    try {
      ({ output } = await getUndetectableClient().getDocument(docId));
    } catch (error) {
      return undetectableErrorResponse(error);
    }
    const humanized = output ? normalizeHumanizedBody(output) : "";
    if (!humanized) {
      return jsonError(409, "not_ready", "Undetectable AI hasn't finished this text yet.");
    }

    // The resume may have been deleted since; the review then relies on the draft.
    const resume = draft.resumeId ? await resumeRepoFor(auth.viewer).get(draft.resumeId) : null;
    // What was sent to Undetectable: the body in the letter, which may have been edited.
    const original = extractBody(source.fullText, draft.portfolioUrl) || source.body;
    let review: Review;
    try {
      review = await reviewHumanized({
        model: await modelOf(auth.viewer, draft),
        effort: draft.effort,
        resumeText: resume?.extractedText ?? null,
        jobDescription: draft.jobDescription,
        texts: [
          {
            original,
            humanized,
            maxWords: humanizedMaxWords(original),
            openingWords: draft.openingWords,
          },
        ],
        subject: claudeWroteSubject(draft, source) ? source.subject : null,
        linkLine: claudesLinkLine(draft, source),
        trustOriginal: applicantAddedFacts(draft),
        totalBudgetMs: CLAUDE_SETTINGS.totalBudgetMs - (Date.now() - started),
      });
    } catch (error) {
      const e = toClaudeError(error);
      return jsonError(e.status, `review_${e.code}`, e.message);
    }
    const body = review.texts[0]!;
    if (!body.ok) {
      return jsonError(
        422,
        "review_rejected",
        `The humanized text was still wrong after the review (${body.why}), so it isn't used.`,
      );
    }

    // Read the draft again: the review takes a few seconds, and answers may have been saved.
    const latest = await repo.get(draftId);
    if (!latest) return jsonError(404, "not_found", "This draft or version no longer exists.");
    if (latest.versions.some((v) => v.undetectableDocumentId === docId)) return done(latest);
    const version = buildHumanizedVersion(
      latest,
      review.subject.fixes.length > 0 ? withSubject(source, review.subject.text!) : source,
      { body: body.text, linkLine: review.linkLine.text },
      docId,
      {
        rawText: humanized,
        fixes: [...body.fixes, ...review.linkLine.fixes, ...review.subject.fixes],
      },
    );
    return done(await repo.save(withNewVersion(latest, version)));
  },
);
