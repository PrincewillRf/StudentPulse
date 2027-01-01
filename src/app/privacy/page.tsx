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
        <h2 className="pt-2 text-[16px] font-semibold text-[var(--text)]">
          Account deletion and your data
        </h2>
        <p className="text-[15px] text-[var(--text-soft)]">
          Deleting your account in the app clears your profile details and saved
          items, and attributes your past posts, comments, reviews and complaints
          to <strong>Deleted student</strong>. Those contributions are retained
          so campus information and moderation records stay intact, but they are
          no longer linked to your profile.
        </p>
        <p className="text-[15px] text-[var(--text-soft)]">
          By default, your login email and authentication record are retained in
          our authentication system for security, audit and legal obligations.
          Where the operator has enabled full identity erasure, the
          authentication record is permanently deleted after your contributions
          are transferred to a retained “Deleted student” account. You may also
          contact the operator to request complete identity erasure. This
          practice will be finalised following the NDPA 2023 legal review.
        </p>
        <p className="text-[15px] text-[var(--text-soft)]">
          Moderators may view a user’s email, matric number, or anonymous
          complaint identity only when needed, and every view is logged in the
          audit log.
        </p>
        <p className="text-[15px] text-[var(--text-soft)]">
          Guests cannot view post or Lost &amp; Found photos or Lost contact
          details. Places photos remain visible to guests to help visitors.
        </p>
        <p className="text-[15px] text-[var(--text-soft)]">
          When Yarn (1-on-1 text messaging) is enabled, message text is stored
          temporarily for up to 24 hours and then deleted automatically.
          Reported conversations are temporarily held from automatic deletion
          until a moderator completes a review. Admins never have access to
          Yarn threads or messages. Moderators can open only reported
          conversations with a written reason, and every view is permanently
          recorded in the audit log.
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
