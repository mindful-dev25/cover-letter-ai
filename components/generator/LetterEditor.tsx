import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { OutputType } from "@/lib/schemas/draft";
import type { DraftEditor } from "./useDraftEditor";

type Props = {
  outputType: OutputType;
  editor: DraftEditor;
  readOnly: boolean;
  /** Buttons shown next to Save, such as Humanize. */
  actions?: ReactNode;
};

/** Editable subject (emails) and letter text, plain text only (FR-32), with Save (FR-33). */
export function LetterEditor({ outputType, editor, readOnly, actions }: Props) {
  const { values, change, dirty, status, error, savedAt } = editor;
  const statusText =
    status === "saving"
      ? "Saving…"
      : dirty
        ? "Unsaved changes. Saves automatically."
        : savedAt
          ? "Saved"
          : "";

  return (
    <div className="flex flex-col gap-4">
      {outputType === "email" && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="result-subject">Subject</Label>
          <Input
            id="result-subject"
            value={values.subject}
            readOnly={readOnly}
            onChange={(e) => change({ subject: e.target.value })}
          />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="result-text">Letter</Label>
        <Textarea
          id="result-text"
          value={values.text}
          readOnly={readOnly}
          onChange={(e) => change({ text: e.target.value })}
          rows={14}
          spellCheck
          className="bg-muted/30 px-4 py-3 font-sans text-[0.95rem] leading-relaxed focus-visible:bg-card"
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={readOnly || !dirty || status === "saving"}
          onClick={() => void editor.flush()}
        >
          Save
        </Button>
        {actions}
        <p role="status" className="text-xs text-muted-foreground" data-testid="save-status">
          {statusText}
        </p>
      </div>
      {error && (
        <p id="save-error" role="alert" className="text-sm text-destructive">
          Couldn&apos;t save your edit. {error}
        </p>
      )}
    </div>
  );
}
