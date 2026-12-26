"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { sanitizeReturnPath } from "./redirect";
import { createSupabaseServerClient } from "./supabase-server";
import {
  validateEmail,
  validateLoginInput,
  validatePassword,
  validateSignUpInput,
} from "./validation";

export interface AuthActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

const NOT_CONFIGURED_MESSAGE =
  "Login is not connected yet. Add your dev Supabase keys to .env.local to test accounts.";

/**
 * Builds a safe same-origin callback URL for emailed auth links.
 */
async function getOrigin(): Promise<string> {
  const headerStore = await headers();
  const origin = headerStore.get("origin");
  if (origin && /^https?:\/\/[^/\s]+$/i.test(origin)) {
    return origin;
  }
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const proto = headerStore.get("x-forwarded-proto") ?? "http";
  if (host) {
    return `${proto}://${host}`;
  }
  return "http://localhost:3000";
}

export async function signUpAction(
  _prev: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const acceptedTerms = formData.get("acceptedTerms") === "on";
  const nextPath = sanitizeReturnPath(String(formData.get("next") ?? "/"));

  const check = validateSignUpInput({ email, password, acceptedTerms });
  if (!check.ok) {
    return {
      status: "error",
      message: "Check the highlighted fields and try again.",
      fieldErrors: check.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: "error", message: NOT_CONFIGURED_MESSAGE };
  }

  const origin = await getOrigin();
  const callbackUrl = `${origin}/auth/callback?next=${encodeURIComponent(nextPath)}`;

  const { data, error } = await supabase.auth.signUp({
    email: check.email,
    password,
    options: {
      emailRedirectTo: callbackUrl,
      data: {
        // Record consent timestamp when creating the account.
        terms_accepted_at: new Date().toISOString(),
      },
    },
  });

  if (error) {
    return {
      status: "error",
      message: "Could not create your account. Check your email and try again.",
    };
  }

  // If email confirmation is turned off on dev, the user already has a session.
  if (data.session) {
    redirect(nextPath);
  }

  return {
    status: "success",
    message:
      "Account created. Check your email inbox for the confirmation link to sign in.",
  };
}

export async function signInAction(
  _prev: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const nextPath = sanitizeReturnPath(String(formData.get("next") ?? "/"));

  const check = validateLoginInput({ email, password });
  if (!check.ok) {
    return {
      status: "error",
      message: "Check the highlighted fields and try again.",
      fieldErrors: check.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: "error", message: NOT_CONFIGURED_MESSAGE };
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: check.email,
    password,
  });

  if (error) {
    // Generic message prevents revealing whether an email is registered.
    return {
      status: "error",
      message: "Email or password did not match. Try again or reset your password.",
    };
  }

  redirect(nextPath);
}

export async function requestPasswordResetAction(
  _prev: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const email = String(formData.get("email") ?? "");
  const emailError = validateEmail(email);

  if (emailError) {
    return {
      status: "error",
      message: emailError,
      fieldErrors: { email: emailError },
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: "error", message: NOT_CONFIGURED_MESSAGE };
  }

  const origin = await getOrigin();
  const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`;

  await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo,
  });

  // Always show the same neutral confirmation to prevent account enumeration.
  return {
    status: "success",
    message:
      "If an account exists for that email, a password reset link is on its way.",
  };
}

export async function updatePasswordAction(
  _prev: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  const passwordError = validatePassword(password, true);
  if (passwordError) {
    return {
      status: "error",
      message: passwordError,
      fieldErrors: { password: passwordError },
    };
  }

  if (password !== confirm) {
    return {
      status: "error",
      message: "Passwords do not match.",
      fieldErrors: { confirmPassword: "Passwords do not match." },
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: "error", message: NOT_CONFIGURED_MESSAGE };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return {
      status: "error",
      message: "Could not update your password. Open the reset link again and retry.",
    };
  }

  redirect("/me");
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  redirect("/");
}
