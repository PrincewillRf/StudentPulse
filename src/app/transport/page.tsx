import type { Metadata } from "next";
import { AppShell } from "@/modules/core/components/AppShell";
import { EmptyState } from "@/modules/core/components/StateViews";

export const metadata: Metadata = { title: "Transport" };

export default function TransportPage() {
  return (
    <AppShell>
      <div className="border-b border-[var(--line)] px-4 py-3">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Transport
        </h1>
        <p className="text-[12px] text-[var(--text-soft)]">
          Inter-campus fares for Permsite, Ishieke, Presco, and CAS.
        </p>
      </div>
      <EmptyState
        title="Fare board coming in Step 7"
        description="Six inter-campus routes with weekly fare trends, 7-day student polls, and fare complaints will appear here."
      />
    </AppShell>
  );
}
