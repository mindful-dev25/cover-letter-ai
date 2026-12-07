import { InfinityIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { UsageStatus } from "@/lib/schemas/draft";

/**
 * When the next slot frees up, in local time: "at 3:42 PM", "tomorrow at 3:42 PM" or
 * "on Sat, Dec 6 at 3:42 PM". With a rolling 24-hour window it is usually tomorrow.
 */
export function formatNextAvailable(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (date.toDateString() === now.toDateString()) return `at ${time}`;
  if (date.toDateString() === tomorrow.toDateString()) return `tomorrow at ${time}`;
  const day = date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return `on ${day} at ${time}`;
}

/** The usage in a 429 `daily_limit_reached` answer: nothing left until `nextAvailableAt`. */
export function limitReachedUsage(body: Record<string, unknown>): UsageStatus {
  return {
    unlimited: false,
    limit: typeof body.limit === "number" ? body.limit : 0,
    remaining: 0,
    nextAvailableAt: typeof body.nextAvailableAt === "string" ? body.nextAvailableAt : null,
  };
}

/** Drafts and revisions a guest has left today (FR-46), or "Unlimited" for the owner. */
export function LimitBadge({ usage }: { usage: UsageStatus | null }) {
  if (!usage) return null;
  if (usage.unlimited) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="limit-badge">
        <span className="inline-flex items-center gap-1.5">
          <InfinityIcon aria-hidden className="size-4 text-primary" />
          Unlimited drafts
        </span>
      </p>
    );
  }
  const dots = Math.min(usage.limit, 10);
  const filled = Math.round((usage.remaining / Math.max(usage.limit, 1)) * dots);
  return (
    <p className="text-sm text-muted-foreground" data-testid="limit-badge">
      <span className="inline-flex items-center gap-2">
        <span aria-hidden className="inline-flex gap-1">
          {Array.from({ length: dots }, (_, i) => (
            <span
              key={i}
              className={cn(
                "size-2 rounded-full transition-colors duration-500",
                i < filled ? "bg-primary" : "bg-primary/15",
              )}
            />
          ))}
        </span>
        <span className={usage.remaining === 0 ? "font-medium text-destructive" : undefined}>
          {usage.remaining} of {usage.limit} drafts left today
        </span>
      </span>
      {usage.remaining === 0 && usage.nextAvailableAt && (
        <span className="block">
          Next draft available {formatNextAvailable(usage.nextAvailableAt)}
        </span>
      )}
    </p>
  );
}
