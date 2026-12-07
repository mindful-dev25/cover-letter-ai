import { Suspense } from "react";
import { GeneratorView } from "@/components/generator/GeneratorView";

export default function GeneratorPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Generator</h1>
        <p className="text-muted-foreground">
          Pick a resume, paste a job description and generate a short letter or email.
        </p>
      </div>
      {/* GeneratorView reads `?draft=` from the URL, which isn't known when prerendering. */}
      <Suspense>
        <GeneratorView />
      </Suspense>
    </main>
  );
}
