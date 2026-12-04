"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Resume } from "@/lib/schemas/resume";

type Props = { resume: Resume; busy: boolean; onConfirm: () => void; onCancel: () => void };

/** Delete confirmation (FR-11). */
export function DeleteResumeDialog({ resume, busy, onConfirm, onCancel }: Props) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{resume.label}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Its text is removed and can’t be recovered. Letters already made with it keep their copy
            of the name and portfolio URL.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm} disabled={busy}>
            {busy ? "Deleting…" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
