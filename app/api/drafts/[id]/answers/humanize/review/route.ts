import { modelOf } from "@/lib/claude/models";
import { ANSWER_SETTINGS } from "@/lib/claude/answers";
import { toClaudeError } from "@/lib/claude/errors";
import { reviewHumanized, type ReviewedText } from "@/lib/claude/reviewHumanized";
import { CLAUDE_SETTINGS } from "@/lib/claude/structured";
import { jsonError } from "@/lib/http/errors";
import { withErrors } from "@/lib/http/handler";
import { isUuid, parseJsonBody, requireViewer } from "@/lib/http/route";
import { draftRepoFor } from "@/lib/repos/drafts";
import { resumeRepoFor } from "@/lib/repos/resumes";
import {
  HumanizeAnswersJobsSchema,
  type DraftQuestion,
  type HumanizeAnswersReviewed,
} from "@/lib/schemas/draft";
import { countWords, statedLimit } from "@/lib/text/limits";
import { firstFailureMessage } from "@/lib/undetectable/answers";
import { getUndetectableClient } from "@/lib/undetectable/client";
import { normalizeHumanizedBody } from "@/lib/undetectable/options";
import { undetectableErrorResponse } from "@/lib/undetectable/route";

/** Answers per Claude request; the requests run side by side. */
const PER_REQUEST = 3;

type Finished = { q: DraftQuestion; docId: string; humanized: string };

/** An answer may be as long as Claude's was, or as the app or the question allows. */
function limitsOf(q: DraftQuestion): { maxWords: number; maxChars?: number } {
  const stated = statedLimit(q.question);
  if (stated && "words" in stated) return { maxWords: stated.words };
  const maxWords = Math.max(ANSWER_SETTINGS.hardMaxWords, countWords(q.answer));
  return stated ? { maxWords, maxChars: stated.chars } : { maxWords };
}

/**
 * POST /api/drafts/:id/answers/humanize/review — reviews finished answers like the letter
 * (FR-57, FR-59) and saves them, Claude's own kept in `claudeAnswer`, all in one save so answers
 * finishing together never overwrite each other. `kept` lists answers that were still wrong
 * after the review, where Claude's stays, and `failed` those whose review can be repeated
 * without humanizing again. Doesn't count toward the daily limit (FR-44).
 */
export const POST = withErrors(
  async (request: Request, ctx: RouteContext<"/api/drafts/[id]/answers/humanize/review">) => {
    const started = Date.now();
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    const parsed = await parseJsonBody(request, HumanizeAnswersJobsSchema);
    if (!parsed.ok) return parsed.response;

    const repo = draftRepoFor(auth.viewer);
    const draft = isUuid(id) ? await repo.get(id) : null;
    if (!draft) return jsonError(404, "not_found", "This draft no longer exists.");

    // Answers still to review: the question exists and doesn't show that document yet.
    const open = parsed.data.jobs.flatMap(({ questionId, docId }) => {
      const q = draft.questions.find((x) => x.id === questionId);
      return q && q.humanizeDocId !== docId ? [{ q, docId }] : [];
    });
    let client: ReturnType<typeof getUndetectableClient>;
    try {
      client = getUndetectableClient();
    } catch (error) {
      return undetectableErrorResponse(error);
    }
    const documents = await Promise.allSettled(open.map((job) => client.getDocument(job.docId)));
    const finished: Finished[] = [];
    const failed: string[] = [];
    const errors: unknown[] = [];
    documents.forEach((result, i) => {
      const { q, docId } = open[i]!;
      const output = result.status === "fulfilled" ? result.value.output : null;
      const humanized = output ? normalizeHumanizedBody(output) : "";
      if (humanized) return void finished.push({ q, docId, humanized });
      failed.push(q.id);
      if (result.status === "rejected") errors.push(result.reason);
    });

    const resume = draft.resumeId ? await resumeRepoFor(auth.viewer).get(draft.resumeId) : null;
    const groups: Finished[][] = [];
    for (let i = 0; i < finished.length; i += PER_REQUEST) {
      groups.push(finished.slice(i, i + PER_REQUEST));
    }
    const model = await modelOf(auth.viewer, draft);
    const reviews = await Promise.allSettled(
      groups.map((group) =>
        reviewHumanized({
          model,
          effort: draft.effort,
          resumeText: resume?.extractedText ?? null,
          jobDescription: draft.jobDescription,
          texts: group.map(({ q, humanized }) => ({
            original: q.answer,
            humanized,
            question: q.question,
            ...limitsOf(q),
          })),
          // Answers can be edited by hand and draw on the letter, so take their facts as given.
          trustOriginal: true,
          totalBudgetMs: CLAUDE_SETTINGS.totalBudgetMs - (Date.now() - started),
        }),
      ),
    );

    const reviewed = new Map<string, Finished & { result: ReviewedText }>();
    let message = firstFailureMessage(errors);
    reviews.forEach((review, i) => {
      const group = groups[i]!;
      if (review.status === "fulfilled") {
        group.forEach((f, j) => reviewed.set(f.q.id, { ...f, result: review.value.texts[j]! }));
      } else {
        failed.push(...group.map((f) => f.q.id));
        message ??= toClaudeError(review.reason).message;
      }
    });

    const kept: HumanizeAnswersReviewed["kept"] = [];
    let saved = draft;
    if (reviewed.size > 0) {
      // Read the draft again: it may have been saved while Claude was reading.
      const latest = (await repo.get(draft.id)) ?? draft;
      saved = await repo.save({
        ...latest,
        questions: latest.questions.map((q) => {
          const done = reviewed.get(q.id);
          // An answer changed meanwhile isn't the one that was humanized.
          if (!done || q.claudeAnswer || q.answer !== done.q.answer) return q;
          if (!done.result.ok) {
            kept.push({ questionId: q.id, why: done.result.why });
            return q;
          }
          return {
            ...q,
            answer: done.result.text,
            claudeAnswer: q.answer,
            humanizeDocId: done.docId,
            review: { rawText: done.humanized, fixes: done.result.fixes },
          };
        }),
        updatedAt: new Date().toISOString(),
      });
    }
    return Response.json({
      draft: saved,
      kept,
      failed,
      message,
    } satisfies HumanizeAnswersReviewed);
  },
);
