"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type ProfileValues = { label: string; applicantName: string; portfolioUrl: string };

type Props = {
  idPrefix: string;
  values: ProfileValues;
  errors: Record<string, string>;
  onChange: (values: ProfileValues) => void;
  disabled?: boolean;
};

const FIELDS: Array<{
  key: keyof ProfileValues;
  label: string;
  hint?: string;
  type?: string;
  autoComplete?: string;
}> = [
  { key: "label", label: "Label", hint: "Shown in the resume picker, e.g. “Frontend resume”." },
  {
    key: "applicantName",
    label: "Applicant name",
    hint: "Used in the sign-off.",
    autoComplete: "name",
  },
  {
    key: "portfolioUrl",
    label: "Portfolio URL",
    hint: "Added to every letter, in a sentence that follows from the rest.",
    type: "url",
    autoComplete: "url",
  },
];

/** Label, applicant name and portfolio URL (FR-8), with inline errors. */
export function ResumeFields({ idPrefix, values, errors, onChange, disabled }: Props) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {FIELDS.map((field) => {
        const id = `${idPrefix}-${field.key}`;
        const error = errors[field.key];
        return (
          <div key={field.key} className="flex flex-col gap-1.5">
            <Label htmlFor={id}>{field.label}</Label>
            <Input
              id={id}
              type={field.type ?? "text"}
              autoComplete={field.autoComplete ?? "off"}
              value={values[field.key]}
              disabled={disabled}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-hint`}
              onChange={(e) => onChange({ ...values, [field.key]: e.target.value })}
            />
            <p
              id={`${id}-hint`}
              className={error ? "text-xs text-destructive" : "text-xs text-muted-foreground"}
            >
              {error ?? field.hint}
            </p>
          </div>
        );
      })}
    </div>
  );
}
