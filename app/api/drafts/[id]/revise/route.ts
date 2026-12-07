import { ClaudeError } from "@/lib/claude/errors";
import { reviseLetter } from "@/lib/claude/revise";
import { jsonError } from "@/lib/http/errors";
import { getClientIp } from "@/lib/http/clientIp";
import { isUuid, parseJsonBody, requireViewer } from "@/lib/http/route";
import { buildRevisedVersion, withNewVersion } from "@/lib/letter/versions";
import { createAllowance } from "@/lib/limits/dailyLimit";
import { draftRepoFor } from "@/lib/repos/drafts";
import { resumeRepoFor } from "@/lib/repos/resumes";
import {
  CLAUDE_MODELS,
  DEFAULT_MODEL,
  ReviseRequestSchema,
  type ClaudeModel,
} from "@/lib/schemas/draft";
import { withErrors } from "@/lib/http/handler";

const isClaudeModel = (id: string): id is ClaudeModel => CLAUDE_MODELS.some((m) => m.id === id);

/**
 * POST /api/drafts/:id/revise — rewrites the body of one version with the user's feedback
 * (FR-28 – FR-31) and saves it as a new `revised` version. For a guest it counts toward the
 * daily limit like a new draft (FR-44); the owner has no limit. The browser humanizes it again
 * if the draft's humanizer is on (FR-30).
 */
export const POST = withErrors(
  async (request: Request, ctx: RouteContext<"/api/drafts/[id]/revise">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    const parsed = await parseJsonBody(request, ReviseRequestSchema);
    if (!parsed.ok) return parsed.response;
    const { versionId, feedback } = parsed.data;

    const repo = draftRepoFor(auth.viewer);
    const draft = isUuid(id) ? await repo.get(id) : null;
    const source = draft?.versions.find((v) => v.id === versionId);
    if (!draft || !source) {
      return jsonError(404, "not_found", "This draft or version no longer exists.");
    }
    // The resume may have been deleted since; the revision then works from the letter alone.
    const resume = draft.resumeId ? await resumeRepoFor(auth.viewer).get(draft.resumeId) : null;

    const allowance = createAllowance(auth.viewer, getClientIp(request.headers));
    const refused = await allowance.refuseIfUsedUp();
    if (refused) return refused;

    let letter;
    try {
      letter = await reviseLetter({
        model: isClaudeModel(draft.model) ? draft.model : DEFAULT_MODEL,
        outputType: draft.outputType,
        resumeText: resume?.extractedText ?? null,
        jobDescription: draft.jobDescription,
        currentSubject: source.subject,
        currentText: source.fullText,
        feedback,
      });
    } catch (error) {
      const e = error instanceof ClaudeError ? error : null;
      return jsonError(e?.status ?? 502, e?.code ?? "claude_error", e?.message ?? "Claude failed.");
    }

    const saved = await repo.save(
      withNewVersion(draft, buildRevisedVersion(draft, source, letter, feedback)),
    );
    const usage = await allowance.record();
    return Response.json({ draft: saved, usage }, { status: 201 });
  },
);
