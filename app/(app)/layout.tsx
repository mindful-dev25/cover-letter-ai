import { AppNav } from "@/components/layout/AppNav";
import { LogoutButton } from "@/components/layout/LogoutButton";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-semibold">Cover Letter AI</span>
            <AppNav />
          </div>
          <LogoutButton />
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8">{children}</div>
    </div>
  );
}
