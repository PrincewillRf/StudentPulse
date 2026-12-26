import type { Metadata } from "next";
import { AppShell } from "@/modules/core/components/AppShell";
import { EmptyState } from "@/modules/core/components/StateViews";

export const metadata: Metadata = { title: "Complaints" };

export default function ComplaintsPage() {
  return (
    <AppShell>
      <div className="border-b border-[var(--line)] px-4 py-3">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Complaints
        </h1>
        <p className="text-[12px] text-[var(--text-soft)]">
          Fares and general campus issues, ranked by +1 support.
        </p>
      </div>
      <EmptyState
        title="Complaints coming in Step 10"
        description="Fares and General lists with +1 support, status tracking, and optional anonymity will appear here."
      />
    </AppShell>
  );
}
