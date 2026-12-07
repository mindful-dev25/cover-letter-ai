"use client";

import { useEffect, useState } from "react";

/** Who is using the app, from GET /api/auth/session. */
export type ViewerInfo = { role: "owner" | "guest"; authEnabled: boolean };

/** The viewer, or null while loading (or if the request failed). */
export function useViewer(): ViewerInfo | null {
  const [viewer, setViewer] = useState<ViewerInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((body: Partial<ViewerInfo> | null) => {
        if (cancelled || !body) return;
        setViewer({
          role: body.role === "owner" ? "owner" : "guest",
          authEnabled: !!body.authEnabled,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return viewer;
}
