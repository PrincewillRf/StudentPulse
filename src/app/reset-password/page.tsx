import type { Metadata } from "next";
import { BrandHeader } from "@/modules/core/components/BrandHeader";
import { ResetPasswordForm } from "@/modules/core/components/AuthForms";

export const metadata: Metadata = { title: "Set new password" };

export default function ResetPasswordPage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col bg-[var(--bg)]">
      <BrandHeader />
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 md:py-10">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Choose a new password
        </h1>
        <p className="mt-1 text-[15px] text-[var(--text-soft)]">
          Use a strong password you do not use elsewhere.
        </p>
        <div className="mt-6">
          <ResetPasswordForm />
        </div>
      </main>
    </div>
  );
}
