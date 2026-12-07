"use client";

import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";

/** A page of the app failed to render (NFR-6). The menu above stays usable. */
export default function AppError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <section role="alert" className="flex max-w-xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground">
        This page couldn&apos;t be shown. Your saved resumes and drafts are not affected. Try again,
        or go back to the Generator.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="button" onClick={() => retry()}>
          Try again
        </Button>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Go to the Generator
        </Link>
      </div>
    </section>
  );
}
