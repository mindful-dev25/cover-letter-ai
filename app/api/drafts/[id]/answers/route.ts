import { modelOf } from "@/lib/claude/models";
import { answerQuestions } from "@/lib/claude/answers";
import { ClaudeError } from "@/lib/claude/errors";
import { getClientIp } from "@/lib/http/clientIp";
import { jsonError } from "@/lib/http/errors";
import { withErrors } from "@/lib/http/handler";
import { isUuid, parseJsonBody, requireViewer } from "@/lib/http/route";
import { withReviews } from "@/lib/letter/questions";
import { createAllowance } from "@/lib/limits/dailyLimit";
import { draftRepoFor } from "@/lib/repos/drafts";
import { resumeRepoFor } from "@/lib/repos/resumes";
import { AnswerQuestionsRequestSchema, currentVersion } from "@/lib/schemas/draft";

/**
 * POST /api/drafts/:id/answers — saves the question list, then has Claude answer the questions
 * in `answerIds` from the resume, job description and current letter (FR-53), or, with
 * `feedback`, rewrite their current answers to apply it (FR-58). For a guest one
 * request uses one of today's drafts however many questions it answers (FR-56); the owner has
 * no limit. When only some questions could be answered, those answers are saved and `warning`
 * says what happened to the rest.
 */
export const POST = withErrors(
  async (request: Request, ctx: RouteContext<"/api/drafts/[id]/answers">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    const parsed = await parseJsonBody(request, AnswerQuestionsRequestSchema);
    if (!parsed.ok) return parsed.response;
    const input = parsed.data;

    const repo = draftRepoFor(auth.viewer);
    const draft = isUuid(id) ? await repo.get(id) : null;
    if (!draft) return jsonError(404, "not_found", "This draft no longer exists.");

    const allowance = createAllowance(auth.viewer, getClientIp(request.headers));
    const refused = await allowance.refuseIfUsedUp();
    if (refused) return refused;

    // The resume may have been deleted since; the answers then come from the letter alone.
    const resume = draft.resumeId ? await resumeRepoFor(auth.viewer).get(draft.resumeId) : null;
    const toAnswer = input.questions.filter((q) => input.answerIds.includes(q.id));
    const { answers, error } = await answerQuestions({
      model: await modelOf(auth.viewer, draft),
      effort: draft.effort,
      resumeText: resume?.extractedText ?? null,
      jobDescription: draft.jobDescription,
      coverLetter: currentVersion(draft).fullText,
      questions: toAnswer.map(({ id, question, answer }) => ({
        id,
        question,
        currentAnswer: answer,
      })),
      feedback: input.feedback || undefined,
      voiceSample: draft.voiceSample,
    });
    const failure = error instanceof ClaudeError ? error : null;
    if (answers.size === 0) {
      return jsonError(
        failure?.status ?? 502,
        failure?.code ?? "claude_error",
        failure?.message ?? "Claude failed.",
      );
    }

    // Read the draft again: the letter may have been edited while Claude was writing.
    const latest = (await repo.get(draft.id)) ?? draft;
    const saved = await repo.save({
      ...latest,
      questions: withReviews(input.questions, latest.questions).map((q) => {
        const answer = answers.get(q.id);
        // A new answer from Claude replaces any humanized one (FR-57).
        return answer === undefined
          ? q
          : { ...q, answer, claudeAnswer: "", humanizeDocId: "", review: undefined };
      }),
      updatedAt: new Date().toISOString(),
    });
    const usage = await allowance.record();
    const missed = toAnswer.length - answers.size;
    const warning =
      missed > 0
        ? `${missed} of ${toAnswer.length} questions couldn't be answered. ${failure?.message ?? "Try again."}`
        : null;
    return Response.json({ draft: saved, usage, warning });
  },
);
