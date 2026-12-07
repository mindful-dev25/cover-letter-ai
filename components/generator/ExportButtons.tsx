"use client";

import { Copy, Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { letterFileName } from "@/lib/letter/fileName";
import { paperForLocale } from "@/lib/pdf/layout";
import type { Draft } from "@/lib/schemas/draft";

type Props = {
  draft: Draft;
  /** What's in the editor now, saved or not: the export matches the screen. */
  subject: string;
  text: string;
  disabled: boolean;
};

/** **Download PDF** (FR-35 – FR-37) and the copy buttons (FR-38). */
export function ExportButtons({ draft, subject, text, disabled }: Props) {
  const [downloading, setDownloading] = useState(false);
  const isEmail = draft.outputType === "email";
  const empty = !text.trim();

  async function download() {
    setDownloading(true);
    try {
      // pdf-lib is only loaded when someone downloads.
      const { buildLetterPdf } = await import("@/lib/pdf/letterPdf");
      const fileName = letterFileName(draft);
      const bytes = await buildLetterPdf({
        subject: isEmail ? subject : null,
        text,
        title: fileName.replace(/\.pdf$/, ""),
        author: draft.applicantName,
        paper: paperForLocale(navigator.language),
      });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) {
      console.error("Could not create the PDF:", error);
      toast.error("Couldn't create the PDF. Try again.");
    } finally {
      setDownloading(false);
    }
  }

  async function copy(what: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`Copied the ${what}.`);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it with Ctrl+C or ⌘C.");
    }
  }

  const all =
    isEmail && subject.trim() ? `Subject: ${subject.trim()}\n\n${text.trim()}` : text.trim();

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Export">
      <Button
        type="button"
        size="sm"
        disabled={disabled || empty || downloading}
        onClick={() => void download()}
      >
        <Download aria-hidden />
        {downloading ? "Creating PDF…" : "Download PDF"}
      </Button>
      {isEmail && (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || !subject.trim()}
            onClick={() => void copy("subject", subject.trim())}
          >
            <Copy aria-hidden />
            Copy subject
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || empty}
            onClick={() => void copy("body", text.trim())}
          >
            <Copy aria-hidden />
            Copy body
          </Button>
        </>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || empty}
        onClick={() => void copy(isEmail ? "subject and body" : "letter", all)}
      >
        <Copy aria-hidden />
        Copy all
      </Button>
    </div>
  );
}
