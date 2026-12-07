"use client";

import { FileTextIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { IconChip } from "@/components/layout/IconChip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Resume } from "@/lib/schemas/resume";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

type Props = {
  resumes: Resume[];
  onEdit: (resume: Resume) => void;
  onDelete: (resume: Resume) => void;
};

/** Saved resumes with label, file name, name, URL and date (FR-9). */
export function ResumeList({ resumes, onEdit, onDelete }: Props) {
  if (resumes.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed bg-card/70 px-4 py-10 text-center text-sm text-muted-foreground">
        No resumes yet. Upload a PDF to get started.
      </p>
    );
  }

  return (
    <ul className="grid gap-4 lg:grid-cols-2" aria-label="Saved resumes">
      {resumes.map((resume, i) => (
        <li
          key={resume.id}
          className="animate-rise"
          style={{ "--rise-delay": `${Math.min(i, 8) * 60}ms` } as React.CSSProperties}
        >
          <Card
            role="article"
            aria-label={resume.label}
            className="h-full transition-shadow duration-200 hover:shadow-md hover:shadow-primary/10"
          >
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-3">
                <IconChip icon={FileTextIcon} tone="violet" className="mt-0.5" />
                <div className="flex min-w-0 flex-col gap-1">
                  <CardTitle className="break-words">{resume.label}</CardTitle>
                  <Badge variant="secondary" className="w-fit max-w-full truncate">
                    {resume.fileName}
                  </Badge>
                </div>
              </div>
              <div className="flex gap-1">
                <Button variant="outline" size="sm" onClick={() => onEdit(resume)}>
                  <PencilIcon aria-hidden />
                  Edit
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onDelete(resume)}>
                  <Trash2Icon aria-hidden />
                  Delete
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-x-6 gap-y-1.5 rounded-xl bg-muted/50 px-4 py-3 text-sm sm:grid-cols-[auto_1fr]">
                <dt className="text-muted-foreground">Name</dt>
                <dd>{resume.applicantName}</dd>
                <dt className="text-muted-foreground">Portfolio</dt>
                <dd className="break-all">
                  <a
                    href={resume.portfolioUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {resume.portfolioUrl}
                  </a>
                </dd>
                <dt className="text-muted-foreground">Uploaded</dt>
                <dd>
                  <time dateTime={resume.createdAt}>{formatDate(resume.createdAt)}</time>
                </dd>
              </dl>
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  );
}
