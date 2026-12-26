import type { Metadata } from "next";
import Link from "next/link";
import { BrandHeader } from "@/modules/core/components/BrandHeader";
import { APP_IDENTITY } from "@/modules/core/config";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col bg-[var(--bg)]">
      <BrandHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-6 md:py-10">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Privacy Policy (Draft)
        </h1>
        <p className="rounded-[8px] bg-[var(--surface-info)] p-3 text-[12px] text-[var(--text)]">
          Placeholder draft only — must be reviewed by a Nigerian lawyer under
          the Nigeria Data Protection Act 2023 before launch.
        </p>
        <p className="text-[15px] text-[var(--text)]">
          {APP_IDENTITY.name} collects only the information needed to run the
          app: your email address for login, plus optional profile details you
          choose to add (display name, home campus, faculty, department, level,
          and optional matric number).
        </p>
        <p className="text-[15px] text-[var(--text-soft)]">
          When you delete your account, your profile and email are removed and
          your posts and comments are anonymised (subject to legal review).
          Moderators may view a user’s email, matric number, or anonymous
          complaint identity only when needed, and every view is logged in the
          audit log.
        </p>
        <p className="text-[15px] text-[var(--text-soft)]">
          Guests cannot view post or Lost &amp; Found photos or Lost contact
          details. Places photos remain visible to guests to help visitors.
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
