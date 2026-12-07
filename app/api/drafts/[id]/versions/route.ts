import { jsonError } from "@/lib/http/errors";
import { isUuid, parseJsonBody, requireViewer } from "@/lib/http/route";
import {
  buildEditedVersion,
  buildRestoredVersion,
  canUpdateInPlace,
  withNewVersion,
  withUpdatedNewestVersion,
} from "@/lib/letter/versions";
import { draftRepoFor } from "@/lib/repos/drafts";
import { EditVersionRequestSchema } from "@/lib/schemas/draft";
import { withErrors } from "@/lib/http/handler";

/**
 * POST /api/drafts/:id/versions — saves a manual edit (FR-32, FR-33) or restores an older
 * version as the current one (FR-34). Autosaves from one editing session update their own
 * `edited` version in place instead of adding one per save (plan.md §2.8).
 */
export const POST = withErrors(
  async (request: Request, ctx: RouteContext<"/api/drafts/[id]/versions">) => {
    const auth = await requireViewer(request);
    if (!auth.ok) return auth.response;
    const { id } = await ctx.params;
    const parsed = await parseJsonBody(request, EditVersionRequestSchema);
    if (!parsed.ok) return parsed.response;
    const input = parsed.data;

    const repo = draftRepoFor(auth.viewer);
    const draft = isUuid(id) ? await repo.get(id) : null;
    if (!draft) return jsonError(404, "not_found", "This draft no longer exists.");

    if (input.kind === "restored") {
      const source = draft.versions.find((v) => v.id === input.versionId);
      if (!source) return jsonError(404, "not_found", "This version no longer exists.");
      if (source.id === draft.currentVersionId) {
        return jsonError(409, "already_current", "This version is already the current one.");
      }
      const saved = await repo.save(withNewVersion(draft, buildRestoredVersion(source)));
      return Response.json({ draft: saved }, { status: 201 });
    }

    if (draft.outputType === "email" && !input.subject) {
      return jsonError(400, "invalid_request", "The subject can't be empty.", {
        fieldErrors: { subject: "The subject can't be empty." },
      });
    }
    const edit = { subject: input.subject, fullText: input.fullText };
    if (canUpdateInPlace(draft, input.replaceVersionId)) {
      const previous = draft.versions.at(-1)!;
      const source = draft.versions.find((v) => v.id === previous.sourceVersionId) ?? previous;
      const updated = { ...buildEditedVersion(draft, source, edit), id: previous.id };
      const saved = await repo.save(withUpdatedNewestVersion(draft, updated));
      return Response.json({ draft: saved });
    }
    const base = draft.versions.find((v) => v.id === input.baseVersionId);
    if (!base) return jsonError(404, "not_found", "This version no longer exists.");
    const saved = await repo.save(withNewVersion(draft, buildEditedVersion(draft, base, edit)));
    return Response.json({ draft: saved }, { status: 201 });
  },
);
