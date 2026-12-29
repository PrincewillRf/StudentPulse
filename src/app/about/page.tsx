import type { Metadata } from "next";
import Link from "next/link";
import { BrandHeader } from "@/modules/core/components/BrandHeader";
import { APP_IDENTITY } from "@/modules/core/config";

export const metadata: Metadata = { title: "About" };

export default function AboutPage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col bg-[var(--bg)]">
      <BrandHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-6 md:py-10">
        <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text)]">
          About {APP_IDENTITY.name}
        </h1>
        <p className="font-[family-name:var(--font-wordmark-serif)] text-[16px] italic text-[var(--brand-primary)]">
          {APP_IDENTITY.motto}
        </p>
        <p className="text-[16px] font-medium text-[var(--text)]">
          {APP_IDENTITY.unofficialNotice}
        </p>
        <p className="text-[15px] text-[var(--text)]">{APP_IDENTITY.tagline}</p>
        <p className="text-[15px] text-[var(--text-soft)]">
          {APP_IDENTITY.name} is a student-run companion for{" "}
          {APP_IDENTITY.institutionName} covering Permsite, Ishieke, Presco,
          and CAS — built for campus updates, local places, inter-campus
          transport fares, and complaints.
        </p>
        <p className="text-[12px] text-[var(--text-soft)]">
          This app is not an official EBSU channel. Notices should always be
          confirmed with your department.
        </p>
        <div className="pt-2">
          <Link
            href="/me"
            className="inline-flex min-h-[44px] items-center text-[15px] text-[var(--brand-primary)] underline"
          >
            Back to Me
          </Link>
        </div>
      </main>
    </div>
  );
}
