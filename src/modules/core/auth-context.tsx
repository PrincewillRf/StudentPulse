"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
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
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(supabase !== null);
  const [promptState, setPromptState] = useState<{
    actionLabel: string;
    returnTo: string;
  } | null>(null);

  useEffect(() => {
    if (!supabase) return;

    let active = true;

    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (!active) return;
        setUser(
          data.user && data.user.email
            ? { id: data.user.id, email: data.user.email }
            : null
        );
        setIsLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
        setIsLoading(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!active) return;
        setUser(
          session?.user && session.user.email
            ? { id: session.user.id, email: session.user.email }
            : null
        );
      }
    );

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [supabase]);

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
    }),
    [user, isLoading, supabase, requireAuth, openLoginPrompt, closeLoginPrompt]
  );

  return (
    <AuthContext.Provider value={value}>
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
