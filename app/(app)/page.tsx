import { SparklesIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Suspense } from "react";
import { GeneratorView } from "@/components/generator/GeneratorView";

export default function GeneratorPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon={SparklesIcon}
        title="Generator"
        description={
          <>Pick a resume, paste a job description and generate a short letter or email.</>
        }
      />
      {/* GeneratorView reads `?draft=` from the URL, which isn't known when prerendering. */}
      <Suspense>
        <GeneratorView />
      </Suspense>
    </div>
  );
}
