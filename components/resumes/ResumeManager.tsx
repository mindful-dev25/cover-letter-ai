"use client";

import { LibraryIcon, UploadIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { IconChip } from "@/components/layout/IconChip";
import { Button } from "@/components/ui/button";
import { checkPdfFile, extractPdf } from "@/lib/pdf/extractText";
import { detectProfile } from "@/lib/resume/detectProfile";
import { fieldErrors } from "@/lib/schemas/fieldErrors";
import { ResumeCreateSchema, type Resume } from "@/lib/schemas/resume";
import { resumesApi } from "./api";
import { DeleteResumeDialog } from "./DeleteResumeDialog";
import { DuplicateDialog } from "./DuplicateDialog";
import { PendingResumeCard, type PendingResume } from "./PendingResumeCard";
import { ResumeEditDialog } from "./ResumeEditDialog";
import type { ProfileValues } from "./ResumeFields";
import { ResumeList } from "./ResumeList";
import { UploadDropzone } from "./UploadDropzone";

type Failure = { key: string; fileName: string; message: string };

const newKey = () => crypto.randomUUID();
const labelFromFileName = (name: string) => name.replace(/\.pdf$/i, "").trim() || name;
const sameFile = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The Resumes page: upload, review, save, edit and delete (FR-5 – FR-12). */
export function ResumeManager() {
  const [resumes, setResumes] = useState<Resume[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reading, setReading] = useState<string[]>([]);
  const [pending, setPending] = useState<PendingResume[]>([]);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [editing, setEditing] = useState<Resume | null>(null);
  const [deleting, setDeleting] = useState<Resume | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [duplicate, setDuplicate] = useState<{ item: PendingResume; existing: Resume } | null>(
    null,
  );

  const load = useCallback(async () => {
    const result = await resumesApi.list();
    if (result.ok) {
      setResumes(result.data.resumes);
      setLoadError(null);
    } else {
      setLoadError(result.message);
    }
  }, []);

  useEffect(() => {
    // Initial fetch of saved resumes; setState happens after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const patchPending = (key: string, patch: Partial<PendingResume>) =>
    setPending((items) => items.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const dropPending = (key: string) => setPending((items) => items.filter((p) => p.key !== key));

  /** Reads each PDF in the browser; good ones become cards, bad ones become messages. */
  async function onFiles(files: File[]) {
    // Name and URL: what the resume itself shows when it's obvious, otherwise the newest saved
    // resume's, since they are usually the same.
    const template = resumes?.[0];
    for (const file of files) {
      const problem = checkPdfFile(file);
      if (problem) {
        setFailures((f) => [
          ...f,
          { key: newKey(), fileName: file.name, message: problem.message },
        ]);
        continue;
      }
      setReading((r) => [...r, file.name]);
      try {
        const { text, links } = await extractPdf(file);
        const found = detectProfile(text, links);
        setPending((items) => [
          ...items,
          {
            key: newKey(),
            fileName: file.name,
            text,
            values: {
              label: labelFromFileName(file.name),
              applicantName: found.applicantName ?? template?.applicantName ?? "",
              portfolioUrl: found.portfolioUrl ?? template?.portfolioUrl ?? "",
            },
            found: [
              ...(found.applicantName ? ["name" as const] : []),
              ...(found.portfolioUrl ? ["portfolio URL" as const] : []),
            ],
            errors: {},
            saving: false,
          },
        ]);
      } catch (error) {
        const message = error instanceof Error ? error.message : "This PDF could not be read.";
        setFailures((f) => [...f, { key: newKey(), fileName: file.name, message }]);
      } finally {
        setReading((r) => {
          const i = r.indexOf(file.name);
          return i === -1 ? r : [...r.slice(0, i), ...r.slice(i + 1)];
        });
      }
    }
  }

  function toCreateInput(item: PendingResume) {
    return ResumeCreateSchema.safeParse({
      ...item.values,
      fileName: item.fileName,
      extractedText: item.text,
    });
  }

  async function savePending(item: PendingResume, { skipDuplicateCheck = false } = {}) {
    const parsed = toCreateInput(item);
    if (!parsed.success) return patchPending(item.key, { errors: fieldErrors(parsed.error) });

    const existing = resumes?.find((r) => sameFile(r.fileName, item.fileName));
    if (existing && !skipDuplicateCheck) return setDuplicate({ item, existing });

    patchPending(item.key, { saving: true, errors: {} });
    const result = await resumesApi.create(parsed.data);
    if (!result.ok) {
      return patchPending(item.key, {
        saving: false,
        errors: { _form: result.message, ...result.fieldErrors },
      });
    }
    dropPending(item.key);
    setResumes((list) => [result.data.resume, ...(list ?? [])]);
    toast.success(`Saved “${result.data.resume.label}”.`);
  }

  async function replaceText() {
    if (!duplicate) return;
    const { item, existing } = duplicate;
    patchPending(item.key, { saving: true });
    const result = await resumesApi.update(existing.id, { extractedText: item.text });
    patchPending(item.key, { saving: false });
    setDuplicate(null);
    if (!result.ok) return patchPending(item.key, { errors: { _form: result.message } });
    dropPending(item.key);
    setResumes((list) => (list ?? []).map((r) => (r.id === existing.id ? result.data.resume : r)));
    toast.success(`Replaced the text of “${existing.label}”.`);
  }

  async function keepBoth() {
    if (!duplicate) return;
    const { item } = duplicate;
    setDuplicate(null);
    await savePending(item, { skipDuplicateCheck: true });
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    const result = await resumesApi.remove(deleting.id);
    setDeleteBusy(false);
    if (!result.ok) return toast.error(result.message);
    setResumes((list) => (list ?? []).filter((r) => r.id !== deleting.id));
    toast.success(`Deleted “${deleting.label}”.`);
    setDeleting(null);
  }

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="upload-heading" className="flex flex-col gap-4">
        <h2 id="upload-heading" className="flex items-center gap-2.5 text-lg font-semibold">
          <IconChip icon={UploadIcon} tone="indigo" />
          Upload
        </h2>
        <UploadDropzone onFiles={(files) => void onFiles(files)} />

        {reading.length > 0 && (
          <p role="status" className="text-sm text-muted-foreground">
            Reading {reading.join(", ")}…
          </p>
        )}

        {failures.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Files that could not be read">
            {failures.map((f) => (
              <li
                key={f.key}
                className="flex items-start justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
              >
                <span>
                  <span className="font-medium break-all">{f.fileName}</span>: {f.message}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Dismiss message about ${f.fileName}`}
                  onClick={() => setFailures((list) => list.filter((x) => x.key !== f.key))}
                >
                  <XIcon />
                </Button>
              </li>
            ))}
          </ul>
        )}

        {pending.map((item) => (
          <PendingResumeCard
            key={item.key}
            item={item}
            onChange={(values: ProfileValues) => patchPending(item.key, { values })}
            onSave={() => void savePending(item)}
            onDiscard={() => dropPending(item.key)}
          />
        ))}
      </section>

      <section aria-labelledby="saved-heading" className="flex flex-col gap-4">
        <h2 id="saved-heading" className="flex items-center gap-2.5 text-lg font-semibold">
          <IconChip icon={LibraryIcon} tone="violet" />
          Saved resumes
          {resumes && resumes.length > 0 && (
            <span
              aria-hidden
              className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground"
            >
              {resumes.length}
            </span>
          )}
        </h2>
        {loadError ? (
          <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
            {loadError}
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : resumes === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <ResumeList resumes={resumes} onEdit={setEditing} onDelete={setDeleting} />
        )}
      </section>

      {editing && (
        <ResumeEditDialog
          key={editing.id}
          resume={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setResumes((list) => (list ?? []).map((r) => (r.id === saved.id ? saved : r)));
            setEditing(null);
            toast.success(`Saved “${saved.label}”.`);
          }}
        />
      )}
      {deleting && (
        <DeleteResumeDialog
          resume={deleting}
          busy={deleteBusy}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleting(null)}
        />
      )}
      {duplicate && (
        <DuplicateDialog
          existing={duplicate.existing}
          busy={duplicate.item.saving}
          onReplace={() => void replaceText()}
          onKeepBoth={() => void keepBoth()}
          onCancel={() => setDuplicate(null)}
        />
      )}
    </div>
  );
}
