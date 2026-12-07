import { HistoryIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { HistoryView } from "@/components/history/HistoryView";

export default function HistoryPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon={HistoryIcon}
        title="History"
        description={
          <>Your saved cover letters and emails. Open one to revise, edit or download it.</>
        }
      />
      <HistoryView />
    </div>
  );
}
