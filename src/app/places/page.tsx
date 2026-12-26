import type { Metadata } from "next";
import { AppShell } from "@/modules/core/components/AppShell";
import { EmptyState } from "@/modules/core/components/StateViews";

export const metadata: Metadata = { title: "Places" };

export default function PlacesPage() {
  return (
    <AppShell>
      <div className="border-b border-[var(--line)] px-4 py-3">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">Places</h1>
        <p className="text-[12px] text-[var(--text-soft)]">
          Hostels, food, print, laundry, health, and hangouts around EBSU.
        </p>
      </div>
      <EmptyState
        title="Places directory coming in Step 9"
        description="Student-added places with Inside/Around campus filters, confirmations, and reviews will appear here. Places photos will stay visible to guests."
      />
    </AppShell>
  );
}
