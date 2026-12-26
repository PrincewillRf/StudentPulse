import { PASSWORD_MIN_LENGTH } from "./config";

/**
 * Plain, shared input checks used on both client forms and Server Actions.
 * Server Actions always re-run these checks — never trust the browser alone.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateEmail(raw: string): string | null {
  const email = normalizeEmail(raw);
  if (!email) return "Enter your email address.";
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function validatePassword(raw: string, isNewPassword: boolean): string | null {
  if (!raw) return "Enter your password.";
  if (isNewPassword && raw.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (raw.length > 128) {
    return "Password is too long (maximum 128 characters).";
  }
  return null;
}

export function validateSignUpInput(input: {
  email: string;
  password: string;
  acceptedTerms: boolean;
}): { ok: true; email: string } | { ok: false; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};

  const emailError = validateEmail(input.email);
  if (emailError) fieldErrors.email = emailError;

  const passwordError = validatePassword(input.password, true);
  if (passwordError) fieldErrors.password = passwordError;

  if (!input.acceptedTerms) {
    fieldErrors.acceptedTerms = "Accept the Terms and Privacy Policy to continue.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return { ok: true, email: normalizeEmail(input.email) };
}

export function validateLoginInput(input: {
  email: string;
  password: string;
}): { ok: true; email: string } | { ok: false; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};

  const emailError = validateEmail(input.email);
  if (emailError) fieldErrors.email = emailError;

  const passwordError = validatePassword(input.password, false);
  if (passwordError) fieldErrors.password = passwordError;

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return { ok: true, email: normalizeEmail(input.email) };
}
