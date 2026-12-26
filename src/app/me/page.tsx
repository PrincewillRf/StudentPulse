import type { Metadata } from "next";
import { AppShell } from "@/modules/core/components/AppShell";
import { MeScreen } from "@/modules/core/components/MeScreen";

export const metadata: Metadata = { title: "Me" };

export default function MePage() {
  return (
    <AppShell>
      <MeScreen />
    </AppShell>
  );
}
