import { HistoryView } from "@/components/history/HistoryView";

export default function HistoryPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">History</h1>
        <p className="text-muted-foreground">
          Your saved cover letters and emails. Open one to revise, edit or download it.
        </p>
      </div>
      <HistoryView />
    </main>
  );
}
