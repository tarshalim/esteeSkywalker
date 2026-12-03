import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { supabase } from "./supabase";
import { errorMessage } from "./errors";
import { ACCOUNT_PATH, returnPathOf } from "./routes";
import { onWindowReturn } from "./windowReturn";
import LoadingSpinner from "../components/LoadingSpinner/LoadingSpinner";

const AuthContext = createContext(null);

// eslint-disable-next-line react-refresh/only-export-components
export const ROLE_LABELS = { pending: "Pending", user: "User", admin: "Admin", super_admin: "Super admin" };

// Supabase Auth needs an email, so usernames map to a synthetic address that
// never receives mail ("Confirm email" must be off in the Supabase dashboard).
// Input containing "@" is used as-is so pre-username accounts can still sign in.
const USERNAME_EMAIL_DOMAIN = "users.skywalker.app";
export const USERNAME_PATTERN = "[A-Za-z0-9_]{3,24}";
// eslint-disable-next-line react-refresh/only-export-components
export function loginEmail(username) {
  const name = username.trim().toLowerCase();
  return name.includes("@") ? name : `${name}@${USERNAME_EMAIL_DOMAIN}`;
}

// A readable message for a failed sign-in or sign-up. Taken usernames come
// back two ways: GoTrue's "User already registered" when the synthetic email
// exists, or "Database error saving new user" when `handle_new_user` hits the
// unique `lower(username)` index (an older account whose username came from a
// different email, e.g. the pre-username backfill). On sign-up the trigger's
// insert is the only database write, so that error almost always means a
// taken name.
// eslint-disable-next-line react-refresh/only-export-components
export function authErrorMessage(error, mode) {
  const message = String(error?.message ?? "");
  if (/already registered/i.test(message)) return "That username is taken.";
  if (/invalid login credentials/i.test(message)) return "Wrong username or password.";
  if (mode === "signup" && /database error saving new user/i.test(message)) {
    return "That username is taken. Try another one.";
  }
  return errorMessage(error);
}

// The name shown for an account: its trimmed display name, else its username.
// Same rule as the `stamp_blog_author` trigger, which writes it onto posts.
// eslint-disable-next-line react-refresh/only-export-components
export function accountDisplayName(user, username) {
  return user?.user_metadata?.display_name?.trim() || username || null;
}

// The cached profile, only while it belongs to `userId`. Signing out drops it,
// so signing back in as the same account waits for a fresh role instead of
// reusing the one from before (which may have been approved or revoked since).
// eslint-disable-next-line react-refresh/only-export-components
export function profileForUser(profile, userId) {
  return userId && profile?.userId === userId ? profile : null;
}

// Without Supabase configured there's no auth at all — the localStorage mock
// is single-user, so `canEdit` is always true in that mode. With Supabase,
// editing needs the admin or super_admin role (see the roles migration).
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(Boolean(supabase));
  // Tagged with the user id so a stale role never leaks across sign-ins.
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    if (!supabase) return;
    // onAuthStateChange emits INITIAL_SESSION on subscribe, so it is the single
    // source of truth. A separate getSession().then() raced it and, if it ever
    // rejected, left `loading` true forever (blank protected routes).
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      setProfile((current) => profileForUser(current, nextUser?.id));
      setSessionLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = user?.id;
  useEffect(() => {
    if (!supabase || !userId) return;
    let cancelled = false;
    const load = (initial) =>
      supabase
        .from("profiles")
        .select("role, username")
        .eq("id", userId)
        .maybeSingle()
        .then(({ data, error }) => {
          if (cancelled) return;
          if (error) {
            console.error("Failed to load profile role", error);
            // A failed refresh keeps the role we have; only the first load
            // fails closed (an unreadable role is treated as pending).
            if (!initial) return;
          }
          setProfile({ userId, role: data?.role ?? "pending", username: data?.username ?? null });
        });
    load(true);
    // Re-read the role when the user comes back to the tab, so a pending
    // account that was approved meanwhile (or a role a super admin changed)
    // takes effect without signing out and back in.
    const off = onWindowReturn(() => load(false));
    return () => {
      cancelled = true;
      off();
    };
  }, [userId]);

  const ownProfile = profileForUser(profile, userId);
  const role = ownProfile?.role ?? null;
  const username = ownProfile?.username || user?.user_metadata?.username || null;
  const isAdmin = role === "admin" || role === "super_admin";
  const loading = sessionLoading || Boolean(userId && !role);

  const value = useMemo(
    () => ({
      user,
      username,
      role,
      loading,
      enabled: Boolean(supabase),
      isAdmin,
      isPending: role === "pending",
      isSuperAdmin: role === "super_admin",
      canEdit: !supabase || isAdmin,
      // Resolves to an error message, or null on success; onAuthStateChange
      // (SIGNED_OUT) clears `user` everywhere.
      signOut: async () => {
        if (!supabase) return null;
        const { error } = await supabase.auth.signOut();
        return error ? errorMessage(error) : null;
      },
    }),
    [user, username, role, loading, isAdmin]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}

// Route guard: bounces visitors without edit rights to /account, then back
// here after they sign in.
export function RequireAuth({ children }) {
  const { canEdit, loading } = useAuth();
  const location = useLocation();
  // A spinner, not null: protected pages used to sit blank during the session check.
  if (loading) return <LoadingSpinner fullPage label="Checking your account…" />;
  if (!canEdit) return <Navigate to={ACCOUNT_PATH} replace state={{ from: returnPathOf(location) }} />;
  return children;
}

// Route guard for admin-only pages. Anyone else (signed out, read-only, or
// mock mode with no accounts) gets `fallback` — the 404 page — so the route
// doesn't reveal that it exists. The server enforces the same rule.
export function RequireAdmin({ children, fallback = null }) {
  const { enabled, isAdmin, loading } = useAuth();
  if (loading) return <LoadingSpinner fullPage label="Checking your account…" />;
  if (!enabled || !isAdmin) return fallback;
  return children;
}
