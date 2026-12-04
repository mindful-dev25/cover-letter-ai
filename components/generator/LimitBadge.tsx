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

/** Drafts left for this IP today (FR-46). */
export function LimitBadge({ usage }: { usage: UsageStatus | null }) {
  if (!usage) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="limit-badge">
      <span className={usage.remaining === 0 ? "font-medium text-destructive" : undefined}>
        {usage.remaining} of {usage.limit} drafts left today
      </span>
      {usage.remaining === 0 && usage.nextAvailableAt && (
        <span className="block">
          Next draft available {formatNextAvailable(usage.nextAvailableAt)}
        </span>
      )}
    </p>
  );
}
