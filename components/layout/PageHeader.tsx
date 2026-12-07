import type { LucideIcon } from "lucide-react";
import { IconChip } from "./IconChip";

/** The title block at the top of each page: icon, heading and a one-line description. */
export function PageHeader({
  icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: React.ReactNode;
}) {
  return (
    <div className="animate-rise flex items-start gap-4">
      <IconChip icon={icon} tone="brand" size="lg" />
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        <p className="text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}
