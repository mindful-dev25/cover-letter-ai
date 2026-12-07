"use client";

import { LogInIcon, LogOutIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useViewer } from "./useViewer";

/**
 * Logging in is optional. A guest sees a **Log in** link (unlimited drafts with the password);
 * the owner sees **Log out**. Hidden when no APP_PASSWORD is set, since nobody can log in.
 */
export function AccountButton() {
  const viewer = useViewer();
  const pathname = usePathname();
  const [pending, setPending] = useState(false);

  if (!viewer?.authEnabled) return null;

  if (viewer.role === "guest") {
    const next = pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
    return (
      <div className="flex items-center gap-2">
        <Badge variant="secondary">Guest</Badge>
        <Link href={`/login${next}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <LogInIcon aria-hidden />
          Log in
        </Link>
      </div>
    );
  }

  async function logout() {
    setPending(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      // Back to this browser's guest space. A full page load, so no owner data stays in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
    }
  }

  return (
    <Button variant="ghost" size="sm" onClick={logout} disabled={pending}>
      <LogOutIcon aria-hidden />
      {pending ? "Logging out…" : "Log out"}
    </Button>
  );
}
