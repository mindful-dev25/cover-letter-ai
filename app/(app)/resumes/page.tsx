import { FileTextIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import type { Metadata } from "next";
import { ResumeManager } from "@/components/resumes/ResumeManager";

export const metadata: Metadata = { title: "Resumes · Cover Letter AI" };

export default function ResumesPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon={FileTextIcon}
        title="Resumes"
        description={<>Upload your resume PDFs. Only the text and file name are saved.</>}
      />
      <ResumeManager />
    </div>
  );
}
