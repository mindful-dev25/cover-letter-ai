import { PenLineIcon } from "lucide-react";
import { IconChip } from "./IconChip";

/** The app's name with its logo mark, in the header. */
export function Brand() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <IconChip icon={PenLineIcon} tone="brand" />
      <span className="text-base font-semibold tracking-tight">Cover Letter AI</span>
    </span>
  );
}
