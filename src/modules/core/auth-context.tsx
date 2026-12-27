"use client";

import {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { createSupabaseBrowserClient } from "./supabase-browser";
import { LoginPromptSheet } from "./components/LoginPromptSheet";

export interface AuthUser {
  id: string;
  email: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  isSupabaseReady: boolean;
  /**
   * Call before any student-only action (comment, share, post, save, vote,
   * follow, report). Returns true if logged in; otherwise opens the login
   * prompt sheet and returns false.
   */
  requireAuth: (actionLabel: string) => boolean;
  openLoginPrompt: (actionLabel: string) => void;
  closeLoginPrompt: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Isolated inside <Suspense fallback={null}> so usePathname() never blocks
 * Next.js 16 Cache Components prerendering on dynamic routes.
 */
function PathnameAuthSync({
  onPathChange,
}: {
  onPathChange: () => void;
}) {
  const pathname = usePathname();
  useEffect(() => {
    onPathChange();
  }, [pathname, onPathChange]);
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(supabase !== null);
  const [promptState, setPromptState] = useState<{
    actionLabel: string;
    returnTo: string;
  } | null>(null);

  const syncUser = useCallback(async () => {
    if (!supabase) return;
    try {
      // Read the cookie immediately so soft redirects after signInAction /
      // signOutAction update the UI without a race or stale login prompt.
      const { data: sessionData } = await supabase.auth.getSession();
      const sessionUser = sessionData.session?.user;
      if (!sessionUser?.email) {
        setUser(null);
        setIsLoading(false);
        return;
      }
      setUser({ id: sessionUser.id, email: sessionUser.email });
      setIsLoading(false);

      // Confirm with the Auth server in the background.
      const { data: userData, error } = await supabase.auth.getUser();
      if (error || !userData.user?.email) {
        setUser(null);
      } else {
        setUser({ id: userData.user.id, email: userData.user.email });
      }
    } catch {
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, [supabase]);

  const handlePathChange = useCallback(() => {
    if (!supabase) return;
    void syncUser();
  }, [supabase, syncUser]);

  useEffect(() => {
    if (!supabase) return;

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setUser(
          session?.user && session.user.email
            ? { id: session.user.id, email: session.user.email }
            : null
        );
        setIsLoading(false);
      }
    );

    const handleFocus = () => {
      void syncUser();
    };
    window.addEventListener("focus", handleFocus);

    return () => {
      subscription.subscription.unsubscribe();
      window.removeEventListener("focus", handleFocus);
    };
  }, [supabase, syncUser]);

  const openLoginPrompt = useCallback((actionLabel: string) => {
    const currentPath =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/";
    setPromptState({ actionLabel, returnTo: currentPath });
  }, []);

  const closeLoginPrompt = useCallback(() => {
    setPromptState(null);
  }, []);

  const requireAuth = useCallback(
    (actionLabel: string) => {
      if (user) return true;
      openLoginPrompt(actionLabel);
      return false;
    },
    [user, openLoginPrompt]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isSupabaseReady: supabase !== null,
      requireAuth,
      openLoginPrompt,
      closeLoginPrompt,
      refreshUser: syncUser,
    }),
    [user, isLoading, supabase, requireAuth, openLoginPrompt, closeLoginPrompt, syncUser]
  );

  return (
    <AuthContext.Provider value={value}>
      <Suspense fallback={null}>
        <PathnameAuthSync onPathChange={handlePathChange} />
      </Suspense>
      {children}
      <LoginPromptSheet
        isOpen={promptState !== null}
        actionLabel={promptState?.actionLabel ?? "continue"}
        returnTo={promptState?.returnTo ?? "/"}
        onClose={closeLoginPrompt}
      />
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return ctx;
}
