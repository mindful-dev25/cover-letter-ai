"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ResumeFields, type ProfileValues } from "./ResumeFields";

export type PendingResume = {
  key: string;
  fileName: string;
  text: string;
  values: ProfileValues;
  /** Fields filled in from the resume's own text, to point out for checking. */
  found?: Array<"name" | "portfolio URL">;
  errors: Record<string, string>;
  saving: boolean;
};

type Props = {
  item: PendingResume;
  onChange: (values: ProfileValues) => void;
  onSave: () => void;
  onDiscard: () => void;
};

/** A freshly read PDF waiting for its label, name and portfolio URL (FR-8). */
export function PendingResumeCard({ item, onChange, onSave, onDiscard }: Props) {
  return (
    <Card
      role="region"
      aria-label={`New resume ${item.fileName}`}
      className="animate-rise ring-primary/30"
    >
      <CardHeader>
        <CardTitle className="break-all">{item.fileName}</CardTitle>
        <CardDescription>
          {item.text.length.toLocaleString("en-US")} characters of text found.{" "}
          {item.found?.length
            ? `The ${item.found.join(" and ")} came from the resume; check the details, then save.`
            : "Check the details, then save."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSave();
          }}
        >
          <ResumeFields
            idPrefix={`pending-${item.key}`}
            values={item.values}
            errors={item.errors}
            onChange={onChange}
            disabled={item.saving}
          />
          {item.errors._form && (
            <p role="status" className="text-sm text-destructive">
              {item.errors._form}
            </p>
          )}
          <details className="rounded-xl border bg-muted/40 px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">Show extracted text</summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap font-sans text-xs text-muted-foreground">
              {item.text}
            </pre>
          </details>
          <div className="flex gap-2">
            <Button type="submit" disabled={item.saving}>
              {item.saving ? "Saving…" : "Save resume"}
            </Button>
            <Button type="button" variant="ghost" onClick={onDiscard} disabled={item.saving}>
              Discard
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
