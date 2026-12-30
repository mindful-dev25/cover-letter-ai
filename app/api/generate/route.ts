import { generateLetter } from "@/lib/claude/generate";
import { isOffered } from "@/lib/claude/models";
import { ClaudeError } from "@/lib/claude/errors";
import { getClientIp } from "@/lib/http/clientIp";
import { jsonError } from "@/lib/http/errors";
import { parseJsonBody, requireViewer } from "@/lib/http/route";
import { assembleLetter } from "@/lib/letter/templates";
import { createAllowance } from "@/lib/limits/dailyLimit";
import { draftRepoFor } from "@/lib/repos/drafts";
import { resumeRepoFor } from "@/lib/repos/resumes";
import { GenerateRequestSchema, type Draft } from "@/lib/schemas/draft";
import { withErrors } from "@/lib/http/handler";

/**
 * POST /api/generate — a new draft (FR-13 – FR-20). For a guest, checks the daily limit first
 * and makes no Claude call when it's reached (FR-47); only a successful generation uses a slot
 * (FR-45). The owner has no limit.
 */
export const POST = withErrors(async (request: Request) => {
  const auth = await requireViewer(request);
  if (!auth.ok) return auth.response;
  const body = await parseJsonBody(request, GenerateRequestSchema);
  if (!body.ok) return body.response;
  const input = body.data;

  const allowance = createAllowance(auth.viewer, getClientIp(request.headers));
  const refused = await allowance.refuseIfUsedUp();
  if (refused) return refused;

  const [resume, offered] = await Promise.all([
    resumeRepoFor(auth.viewer).get(input.resumeId),
    isOffered(auth.viewer, input.model),
  ]);
  if (!resume) {
    return jsonError(404, "resume_not_found", "This resume no longer exists. Pick another one.");
  }

  if (!offered) {
    return jsonError(
      400,
      "model_not_offered",
      "This Claude model isn't available. Pick another one.",
    );
  }

  let letter;
  try {
    letter = await generateLetter({
      model: input.model,
      effort: input.effort,
      outputType: input.outputType,
      resumeText: resume.extractedText,
      jobDescription: input.jobDescription,
      voiceSample: input.voiceSample,
    });
  } catch (error) {
    const e = error instanceof ClaudeError ? error : null;
    const message =
      e?.code === "timeout" && input.effort !== "low"
        ? "Claude took too long to answer. Try again, or pick a lower effort."
        : (e?.message ?? "Claude failed.");
    return jsonError(e?.status ?? 502, e?.code ?? "claude_error", message);
  }

  const now = new Date().toISOString();
  const versionId = crypto.randomUUID();
  const draft: Draft = {
    id: crypto.randomUUID(),
    resumeId: resume.id,
    resumeLabel: resume.label,
    applicantName: resume.applicantName,
    portfolioUrl: resume.portfolioUrl,
    jobDescription: input.jobDescription,
    company: letter.company,
    role: letter.role,
    contactName: letter.contactName,
    openingWords: letter.openingWords,
    ...(input.voiceSample ? { voiceSample: input.voiceSample } : {}),
    outputType: input.outputType,
    model: input.model,
    effort: input.effort,
    humanize: input.humanize,
    currentVersionId: versionId,
    versions: [
      {
        id: versionId,
        kind: "generated",
        subject: letter.subject,
        subjectOptions: letter.subjectOptions,
        body: letter.body,
        fullText: assembleLetter({
          outputType: input.outputType,
          body: letter.body,
          contactName: letter.contactName,
          applicantName: resume.applicantName,
          portfolioUrl: resume.portfolioUrl,
          linkLine: letter.linkLine,
        }),
        feedback: null,
        undetectableDocumentId: null,
        sourceVersionId: null,
        createdAt: now,
      },
    ],
    // Questions found in the job description, to answer later (FR-51).
    questions: letter.questions.map((question) => ({
      id: crypto.randomUUID(),
      question,
      answer: "",
      claudeAnswer: "",
      humanizeDocId: "",
    })),
    createdAt: now,
    updatedAt: now,
  };
  await draftRepoFor(auth.viewer).save(draft);
  const usage = await allowance.record();
  return Response.json({ draft, usage }, { status: 201 });
});
