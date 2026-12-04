import type { Metadata } from "next";
import { ResumeManager } from "@/components/resumes/ResumeManager";

export const metadata: Metadata = { title: "Resumes · Cover Letter AI" };

export default function ResumesPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Resumes</h1>
        <p className="text-muted-foreground">
          Upload your resume PDFs. Only the text and file name are saved.
        </p>
      </div>
      <ResumeManager />
    </main>
  );
}
