import { SettingsIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { SettingsView } from "@/components/settings/SettingsView";

export default function SettingsPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon={SettingsIcon}
        title="Settings"
        description={<>Credits, today&apos;s drafts and your defaults.</>}
      />
      <SettingsView />
    </div>
  );
}
