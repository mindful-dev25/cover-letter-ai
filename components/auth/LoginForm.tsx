"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safeNextPath } from "@/lib/auth/safeNext";

export function LoginForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Nothing to do here for the owner (already logged in) or when no password is set. The proxy
  // can't check this: it runs as a Netlify Edge Function, without the app's storage.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { role?: string; authEnabled?: boolean } | null) => {
        if (cancelled || !body) return;
        if (body.role === "owner" || body.authEnabled === false) {
          const next = new URLSearchParams(window.location.search).get("next");
          router.replace(safeNextPath(next));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (response.ok) {
        const next = new URLSearchParams(window.location.search).get("next");
        router.replace(safeNextPath(next));
        router.refresh();
        return;
      }
      const body = (await response.json().catch(() => null)) as {
        message?: string;
        attemptsLeft?: number;
      } | null;
      let message = body?.message ?? "Login failed. Please try again.";
      if (typeof body?.attemptsLeft === "number" && body.attemptsLeft <= 2) {
        message += ` ${body.attemptsLeft} attempt${body.attemptsLeft === 1 ? "" : "s"} left.`;
      }
      setError(message);
      setPassword("");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "login-error" : undefined}
        />
      </div>
      {error && (
        <p id="login-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        className="h-10"
        disabled={submitting || password.length === 0}
      >
        {submitting ? "Logging in…" : "Log in"}
      </Button>
    </form>
  );
}
