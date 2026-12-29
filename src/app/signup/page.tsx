import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandHeader } from "@/modules/core/components/BrandHeader";
import { SignUpForm } from "@/modules/core/components/AuthForms";
import { LoadingState } from "@/modules/core/components/StateViews";
import { APP_IDENTITY } from "@/modules/core/config";

export const metadata: Metadata = { title: "Create account" };

export default function SignUpPage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col bg-[var(--bg)]">
      <BrandHeader />
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6 md:py-10">
        <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text)]">
          Create account
        </h1>
        <p className="mt-1 font-[family-name:var(--font-wordmark-serif)] text-[14px] italic text-[var(--brand-primary)]">
          {APP_IDENTITY.motto}
        </p>
        <p className="mt-1 text-[13px] text-[var(--text-soft)]">
          {APP_IDENTITY.tagline}
        </p>
        <div className="mt-6">
          <Suspense fallback={<LoadingState label="Loading form..." />}>
            <SignUpForm />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
