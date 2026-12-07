import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Page not found – Cover Letter AI" };

/** Any address the app doesn't have. */
export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="max-w-md text-muted-foreground">
        There&apos;s nothing at this address. Drafts are opened from History.
      </p>
      <Link href="/" className={buttonVariants()}>
        Go to the Generator
      </Link>
    </main>
  );
}
