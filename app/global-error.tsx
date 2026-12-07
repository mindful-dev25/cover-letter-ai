"use client";

import "./globals.css";

/** The root layout itself failed (NFR-6). Renders its own document, as Next.js requires. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body className="flex min-h-full flex-col items-center justify-center gap-4 p-8 font-sans">
        <title>Something went wrong – Cover Letter AI</title>
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="max-w-md text-center text-muted-foreground">
          Cover Letter AI couldn&apos;t load. Your saved resumes and drafts are not affected.
        </p>
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          Try again
        </button>
      </body>
    </html>
  );
}
