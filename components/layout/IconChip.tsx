import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const TONES = {
  brand: "bg-brand text-white shadow-sm shadow-primary/30",
  indigo: "bg-indigo-100 text-indigo-700",
  violet: "bg-violet-100 text-violet-700",
  sky: "bg-sky-100 text-sky-700",
  emerald: "bg-emerald-100 text-emerald-700",
  amber: "bg-amber-100 text-amber-700",
  rose: "bg-rose-100 text-rose-700",
} as const;

export type IconTone = keyof typeof TONES;

/** A small coloured square with an icon, used beside headings. Decorative only. */
export function IconChip({
  icon: Icon,
  tone = "indigo",
  size = "sm",
  className,
}: {
  icon: LucideIcon;
  tone?: IconTone;
  size?: "sm" | "lg";
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid shrink-0 place-items-center",
        size === "lg" ? "size-11 rounded-xl [&_svg]:size-5" : "size-7 rounded-lg [&_svg]:size-4",
        TONES[tone],
        className,
      )}
    >
      <Icon />
    </span>
  );
}
