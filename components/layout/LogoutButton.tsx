"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/** Hidden when login is turned off (no APP_PASSWORD), since there is nothing to log out of. */
export function LogoutButton() {
  const router = useRouter();
  const [authEnabled, setAuthEnabled] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { authEnabled?: boolean } | null) => {
        if (!cancelled) setAuthEnabled(body?.authEnabled === true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!authEnabled) return null;

  async function logout() {
    setPending(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      // Navigating re-runs the proxy, which now sees no session.
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <Button variant="ghost" size="sm" onClick={logout} disabled={pending}>
      {pending ? "Logging out…" : "Log out"}
    </Button>
  );
}
