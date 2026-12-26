/**
 * Shared configuration constants for Step 1 (Foundation).
 * Campuses move to the core_campuses database table in Step 2.
 */

export interface CampusItem {
  id: string;
  label: string;
  dotColorVar: string;
}

export const CAMPUSES: readonly CampusItem[] = [
  { id: "permsite", label: "Permsite", dotColorVar: "var(--campus-permsite)" },
  { id: "ishieke", label: "Ishieke", dotColorVar: "var(--campus-ishieke)" },
  { id: "presco", label: "Presco", dotColorVar: "var(--campus-presco)" },
  { id: "cas", label: "CAS", dotColorVar: "var(--campus-cas)" },
] as const;

export const DEFAULT_FEED_TAB = "all";

export const APP_IDENTITY = {
  name: "StudentPulse",
  motto: "Excellence Through Hardwork",
  tagline: "Updates • Places • Fares • Voice",
  unofficialNotice: "Unofficial student app",
  institutionName: "Ebonyi State University (EBSU)",
} as const;

export const PASSWORD_MIN_LENGTH = 8;

/**
 * Returns the public Supabase URL and anon key when configured in .env.local.
 * Never reads or exposes SUPABASE_SERVICE_ROLE_KEY.
 */
export function getSupabasePublicEnv(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) return null;
  if (
    url.includes("your-dev-project-ref") ||
    anonKey.includes("your-dev-anon-public-key")
  ) {
    return null;
  }

  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabasePublicEnv() !== null;
}
