import type { Metadata } from "next";
import { BrandHeader } from "@/modules/core/components/BrandHeader";
import { ForgotPasswordForm } from "@/modules/core/components/AuthForms";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col bg-[var(--bg)]">
      <BrandHeader />
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 md:py-10">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Reset your password
        </h1>
        <p className="mt-1 text-[15px] text-[var(--text-soft)]">
          Enter your email and we will send you a password reset link.
        </p>
        <div className="mt-6">
          <ForgotPasswordForm />
        </div>
      </main>
    </div>
  );
}
