"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { fieldErrors } from "@/lib/schemas/fieldErrors";
import { RESUME_LIMITS, ResumeUpdateSchema, type Resume } from "@/lib/schemas/resume";
import { resumesApi } from "./api";
import { ResumeFields, type ProfileValues } from "./ResumeFields";

type Props = {
  resume: Resume;
  onClose: () => void;
  onSaved: (resume: Resume) => void;
};

/** Edit label, name, URL and the extracted text (FR-10). Mount with a key per resume. */
export function ResumeEditDialog({ resume, onClose, onSaved }: Props) {
  const [values, setValues] = useState<ProfileValues>({
    label: resume.label,
    applicantName: resume.applicantName,
    portfolioUrl: resume.portfolioUrl,
  });
  const [text, setText] = useState(resume.extractedText);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function save() {
    const patch = { ...values, extractedText: text };
    const parsed = ResumeUpdateSchema.safeParse(patch);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setSaving(true);
    const result = await resumesApi.update(resume.id, parsed.data);
    setSaving(false);
    if (!result.ok) return setErrors({ _form: result.message, ...result.fieldErrors });
    onSaved(result.data.resume);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Edit resume</DialogTitle>
          <DialogDescription className="break-all">{resume.fileName}</DialogDescription>
        </DialogHeader>
        <form
          id="edit-resume-form"
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <ResumeFields
            idPrefix="edit"
            values={values}
            errors={errors}
            onChange={setValues}
            disabled={saving}
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-text">Extracted text</Label>
            <Textarea
              id="edit-text"
              rows={14}
              value={text}
              disabled={saving}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={errors.extractedText ? true : undefined}
              aria-describedby="edit-text-hint"
              className="max-h-[45vh] font-mono text-xs"
            />
            <p
              id="edit-text-hint"
              className={
                errors.extractedText ? "text-xs text-destructive" : "text-xs text-muted-foreground"
              }
            >
              {errors.extractedText ??
                `${text.length.toLocaleString("en-US")} / ${RESUME_LIMITS.maxTextChars.toLocaleString("en-US")} characters. Fix anything the PDF reader got wrong.`}
            </p>
          </div>
          {errors._form && (
            <p role="status" className="text-sm text-destructive">
              {errors._form}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="edit-resume-form" disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
