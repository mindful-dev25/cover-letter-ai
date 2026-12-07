import { AppNav } from "@/components/layout/AppNav";
import { Brand } from "@/components/layout/Brand";
import { AccountButton } from "@/components/layout/AccountButton";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col">
      <a
        href="#main"
        className="sr-only rounded-md bg-card px-3 py-2 text-sm font-medium shadow-md focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Brand />
          {/* On phones the menu gets its own row under the name and Log out. */}
          <div className="order-3 w-full sm:order-2 sm:mr-auto sm:w-auto">
            <AppNav />
          </div>
          <div className="order-2 sm:order-3">
            <AccountButton />
          </div>
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8 focus:outline-none sm:px-6 sm:py-10"
      >
        {children}
      </main>
      <footer className="border-t border-border/70">
        <p className="mx-auto w-full max-w-6xl px-4 py-5 text-xs text-muted-foreground sm:px-6">
          Your resumes and drafts are stored privately for this app only. Letters are written by
          Claude and can be humanized with Undetectable AI.
        </p>
      </footer>
    </div>
  );
}
