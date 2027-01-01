import type { Metadata } from "next";
import Link from "next/link";
import { BrandHeader } from "@/modules/core/components/BrandHeader";
import { APP_IDENTITY } from "@/modules/core/config";

export const metadata: Metadata = { title: "Terms of Use" };

export default function TermsPage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col bg-[var(--bg)]">
      <BrandHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-6 md:py-10">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Terms of Use (Draft)
        </h1>
        <p className="rounded-[8px] bg-[var(--surface-info)] p-3 text-[12px] text-[var(--text)]">
          Placeholder draft only — must be reviewed by a Nigerian lawyer under
          the Nigeria Data Protection Act 2023 before launch.
        </p>
        <p className="text-[15px] text-[var(--text)]">
          {APP_IDENTITY.name} is an unofficial, student-run app for{" "}
          {APP_IDENTITY.institutionName}. By creating an account, you agree to
          post respectfully, avoid naming private individuals in complaints, and
          avoid spam, fraud, or harassment.
        </p>
        <p className="text-[15px] text-[var(--text-soft)]">
          Admins may hide (soft-delete) content that violates these rules.
          Hidden content is kept for 30 days before permanent removal by a
          moderator. Author-deleted posts remain visible to admins for 14 days
          and moderators for 21 days for safety and audit purposes.
        </p>
        <p className="text-[15px] text-[var(--text-soft)]">
          Anonymous complaints hide your name from students and admins. For
          abuse prevention, moderators can view the identity behind an anonymous
          complaint, and every view is permanently recorded in the audit log.
        </p>
        <p className="text-[15px] text-[var(--text-soft)]">
          When Yarn (1-on-1 student messaging) is enabled, messages are
          text-only and automatically deleted after 24 hours. You can block or
          report any conversation at any time. If a conversation is reported,
          its messages are held past 24 hours until a moderator resolves the
          report, after which expired messages are purged. Admins cannot access
          Yarn messages.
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
