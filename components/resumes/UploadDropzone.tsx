"use client";

import { FileUpIcon } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Drag-and-drop area plus a file picker for one or more PDFs (FR-5). */
export function UploadDropzone({ onFiles }: { onFiles: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) onFiles(files);
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "animate-rise flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-all duration-200",
        dragging
          ? "scale-[1.01] border-primary bg-accent shadow-lg shadow-primary/10"
          : "border-primary/25 bg-card/70 hover:border-primary/50 hover:bg-accent/40",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-14 place-items-center rounded-2xl bg-brand text-white shadow-md shadow-primary/30 transition-transform duration-300",
          dragging && "-translate-y-1 scale-110",
        )}
      >
        <FileUpIcon className="size-7" />
      </span>
      <div>
        <p className="text-base font-semibold">Drag resume PDFs here</p>
        <p className="text-sm text-muted-foreground">
          PDF only, up to 5 MB each. The text is read in your browser; the file itself is never
          uploaded.
        </p>
      </div>
      <Button type="button" onClick={() => inputRef.current?.click()}>
        Choose PDF files
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="sr-only"
        aria-label="Upload resume PDFs"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = ""; // allow choosing the same file again
          if (files.length > 0) onFiles(files);
        }}
      />
    </div>
  );
}
