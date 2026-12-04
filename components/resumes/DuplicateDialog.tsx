"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Resume } from "@/lib/schemas/resume";

type Props = {
  existing: Resume;
  busy: boolean;
  onReplace: () => void;
  onKeepBoth: () => void;
  onCancel: () => void;
};

/** Same file name as a saved resume: replace its text, or keep both (FR-12). */
export function DuplicateDialog({ existing, busy, onReplace, onKeepBoth, onCancel }: Props) {
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>This file is already uploaded</DialogTitle>
          <DialogDescription>
            “{existing.fileName}” is saved as “{existing.label}”. Replace its text with this file’s
            text, or keep both as separate resumes?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant="outline" onClick={onKeepBoth} disabled={busy}>
            Keep both
          </Button>
          <Button onClick={onReplace} disabled={busy}>
            Replace text
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
