import type { Metadata } from "next";
import Link from "next/link";
import { PenLineIcon } from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { IconChip } from "@/components/layout/IconChip";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Log in · Cover Letter AI" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="animate-rise w-full max-w-sm shadow-xl shadow-primary/10">
        <CardHeader className="items-center gap-3 pt-2 text-center">
          <IconChip icon={PenLineIcon} tone="brand" size="lg" className="mx-auto" />
          <CardTitle>
            <h1 className="text-xl font-semibold tracking-tight">Cover Letter AI</h1>
          </CardTitle>
          <CardDescription>
            Short, tailored cover letters and emails. Log in with the password for unlimited drafts,
            or continue as a guest.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <LoginForm />
          <div className="-mx-5 flex flex-col items-center gap-1 border-t px-5 pt-4 text-center text-sm">
            <Link href="/" className="font-medium text-primary underline-offset-4 hover:underline">
              Continue as a guest
            </Link>
            <p className="text-xs text-muted-foreground">
              Guests get their own space in this browser and a few drafts a day.
            </p>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
