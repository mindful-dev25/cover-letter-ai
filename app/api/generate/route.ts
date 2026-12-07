import { generateLetter } from "@/lib/claude/generate";
import { ClaudeError } from "@/lib/claude/errors";
import { getClientIp } from "@/lib/http/clientIp";
import { jsonError } from "@/lib/http/errors";
import { parseJsonBody, requireAuth } from "@/lib/http/route";
import { assembleLetter } from "@/lib/letter/templates";
import { createDailyLimit } from "@/lib/limits/dailyLimit";
import { createDraftRepo } from "@/lib/repos/drafts";
import { createResumeRepo } from "@/lib/repos/resumes";
import { GenerateRequestSchema, type Draft } from "@/lib/schemas/draft";
import { withErrors } from "@/lib/http/handler";

/**
 * POST /api/generate — a new draft (FR-13 – FR-20). Checks the daily limit first and makes no
 * Claude call when it's reached (FR-47). Only a successful generation uses a slot (FR-45).
 */
export const POST = withErrors(async (request: Request) => {
  const denied = await requireAuth(request);
  if (denied) return denied;
  const body = await parseJsonBody(request, GenerateRequestSchema);
  if (!body.ok) return body.response;
  const input = body.data;

  const ip = getClientIp(request.headers);
  const limit = createDailyLimit();
  const usage = await limit.check(ip);
  if (usage.remaining === 0) {
    const retryAfter = usage.nextAvailableAt
      ? Math.max(1, Math.ceil((Date.parse(usage.nextAvailableAt) - Date.now()) / 1000))
      : undefined;
    return jsonError(
      429,
      "daily_limit_reached",
      `You've used all ${usage.limit} drafts for today.`,
      { ...usage },
      retryAfter ? { headers: { "Retry-After": String(retryAfter) } } : {},
    );
  }

  const resume = await createResumeRepo().get(input.resumeId);
  if (!resume) {
    return jsonError(404, "resume_not_found", "This resume no longer exists. Pick another one.");
  }

  let letter;
  try {
    letter = await generateLetter({
      model: input.model,
      outputType: input.outputType,
      resumeText: resume.extractedText,
      jobDescription: input.jobDescription,
    });
  } catch (error) {
    const e = error instanceof ClaudeError ? error : null;
    return jsonError(e?.status ?? 502, e?.code ?? "claude_error", e?.message ?? "Claude failed.");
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
    outputType: input.outputType,
    model: input.model,
    humanize: input.humanize,
    currentVersionId: versionId,
    versions: [
      {
        id: versionId,
        kind: "generated",
        subject: letter.subject,
        body: letter.body,
        fullText: assembleLetter({
          outputType: input.outputType,
          body: letter.body,
          contactName: letter.contactName,
          applicantName: resume.applicantName,
          portfolioUrl: resume.portfolioUrl,
        }),
        feedback: null,
        undetectableDocumentId: null,
        sourceVersionId: null,
        createdAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
  await createDraftRepo().save(draft);
  const after = await limit.record(ip);
  return Response.json({ draft, usage: after }, { status: 201 });
});
