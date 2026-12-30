import {
  createContext, useContext, useEffect, useRef, useState,
  type FormEvent, type ReactNode
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { passwordStrength, safeNextPath } from "@meridian/shared";
import { supabase, supabaseConfigured } from "./supabase";
import { usePageTitle } from "./utils";

/**
 * Demo-first auth (owner request 2026-12-30): visitors see the homepage
 * calendar demo with real official data, and News and Learn guides are
 * public. Opening a member section (Signals, Markets, Indicators,
 * Watchlist, event pages or Admin) first shows this sign-in /
 * create-account experience, and after login the requested page opens.
 * Legal/static pages stay public.
 */

interface AuthState {
  session: Session | null;
  /** True until the stored session has been read once. */
  loading: boolean;
}

const AuthContext = createContext<AuthState>({ session: null, loading: true });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, loading: Boolean(supabase) });
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setState({ session: data.session, loading: false });
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setState({ session, loading: false });
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}

/** Route wrapper: signed-out visitors get the auth experience in place. */
export function RequireAuth({ children, section }: { children: ReactNode; section: string }) {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (!supabaseConfigured) return <>{children}</>;
  if (loading) {
    return (
      <div role="status" aria-label="Checking your sign-in" className="mx-auto max-w-5xl space-y-2 py-6">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-12 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
        ))}
        <span className="sr-only">Checking your sign-in…</span>
      </div>
    );
  }
  if (session) return <>{children}</>;
  return (
    <AuthExperience
      next={`${location.pathname}${location.search}`}
      heading={`Sign in to open ${section}`}
      subheading="The homepage calendar demo, News and Learn guides are free to explore. Create a free account to unlock signals, markets, indicators, event pages and your watchlist."
    />
  );
}

type Mode = "signin" | "signup";
type Notice = { kind: "error" | "success" | "info"; text: string } | null;

const inputClass =
  "mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 shadow-sm transition placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";

function StrengthMeter({ password }: { password: string }) {
  const strength = passwordStrength(password);
  const barColors = ["bg-slate-300", "bg-red-500", "bg-amber-500", "bg-teal-500", "bg-emerald-600"];
  return (
    <div className="mt-2" aria-live="polite">
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => (
          <span key={step}
            className={`h-1.5 flex-1 rounded-full ${step <= strength.score ? barColors[strength.score] : "bg-slate-200 dark:bg-slate-700"}`} />
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
        {password ? `${strength.label} — ${strength.hint}` : strength.hint}
      </p>
    </div>
  );
}

export function AuthExperience({ next, heading, subheading }: {
  next?: string;
  heading?: string;
  subheading?: string;
}) {
  const navigate = useNavigate();
  const { session } = useAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  /** After sign-up (or resend) we show the check-email + code entry state. */
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const cooldownTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const destination = safeNextPath(next);

  useEffect(() => {
    // Supabase confirmation/recovery links can land here with an error in
    // the URL hash (e.g. expired link). Show it clearly instead of silently
    // presenting a signed-out page.
    if (window.location.hash.includes("error")) {
      const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const description = params.get("error_description")?.replace(/\+/g, " ");
      setNotice({
        kind: "error",
        text: description
          ? `Email link problem: ${description}. Enter your email below and resend the confirmation email, or sign in if your account is already confirmed.`
          : "That email link is invalid or expired. Enter your email below and resend the confirmation email, or sign in if your account is already confirmed."
      });
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    return () => {
      if (cooldownTimer.current) clearInterval(cooldownTimer.current);
    };
  }, []);

  if (!supabaseConfigured || !supabase) {
    return (
      <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-xl font-bold">Sign in unavailable</h1>
        <p className="mt-2 text-sm">Supabase Auth is not configured for this deployment yet.</p>
      </section>
    );
  }
  const client = supabase;

  const startCooldown = () => {
    setCooldown(60);
    if (cooldownTimer.current) clearInterval(cooldownTimer.current);
    cooldownTimer.current = setInterval(() => {
      setCooldown((value) => {
        if (value <= 1 && cooldownTimer.current) clearInterval(cooldownTimer.current);
        return Math.max(0, value - 1);
      });
    }, 1000);
  };

  const resendConfirmation = async () => {
    if (!email) {
      setNotice({ kind: "error", text: "Enter your email address first, then resend the confirmation email." });
      return;
    }
    setBusy(true);
    setNotice(null);
    const { error } = await client.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth?next=${encodeURIComponent(destination)}` }
    });
    setBusy(false);
    if (error) {
      setNotice({ kind: "error", text: error.message });
    } else {
      setAwaitingConfirmation(true);
      startCooldown();
      setNotice({
        kind: "success",
        text: "Confirmation email sent. Open the link in the email, or enter the 6-digit code from the email below if one is shown."
      });
    }
  };

  const verifyCode = async (event: FormEvent) => {
    event.preventDefault();
    if (!email || code.trim().length < 6) {
      setNotice({ kind: "error", text: "Enter your email and the 6-digit code from the confirmation email." });
      return;
    }
    setBusy(true);
    setNotice(null);
    // Supabase email OTP: type "signup" confirms a new account when the
    // email template includes the {{ .Token }} code.
    const { data, error } = await client.auth.verifyOtp({
      email, token: code.trim(), type: "signup"
    });
    setBusy(false);
    if (error) {
      setNotice({
        kind: "error",
        text: `${error.message} If your email only contains a confirmation link (no code), use that link instead, or resend the email below.`
      });
    } else if (data.session) {
      navigate(destination);
    } else {
      setNotice({ kind: "success", text: "Email confirmed. You can sign in now." });
      setAwaitingConfirmation(false);
      setMode("signin");
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      if (mode === "signin") {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) {
          const unconfirmed = /confirm/i.test(error.message);
          setNotice({
            kind: "error",
            text: unconfirmed
              ? "Your email is not confirmed yet. Open the confirmation link we emailed you, enter its 6-digit code below, or resend the confirmation email."
              : error.message
          });
          if (unconfirmed) setAwaitingConfirmation(true);
        } else {
          navigate(destination);
        }
      } else {
        const { data, error } = await client.auth.signUp({
          email, password,
          // Confirmation links must return to this site, not the Supabase
          // dashboard default (localhost). The origin must also be allowed
          // in Supabase Authentication -> URL Configuration.
          options: { emailRedirectTo: `${window.location.origin}/auth?next=${encodeURIComponent(destination)}` }
        });
        if (error) {
          setNotice({ kind: "error", text: error.message });
        } else if (data.session) {
          navigate(destination);
        } else {
          setAwaitingConfirmation(true);
          startCooldown();
          setNotice({
            kind: "success",
            text: `Account created. We sent a confirmation email to ${email}. Open the link in that email to confirm — or enter the 6-digit code from the email below if one is shown. Check spam/junk if it does not arrive in a few minutes.`
          });
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const noticeStyles = {
    error: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
    info: "border-teal-200 bg-teal-50 text-teal-900 dark:border-teal-900 dark:bg-teal-950 dark:text-teal-200"
  } as const;

  return (
    <section aria-label="Sign in or create account"
      className="mx-auto grid max-w-5xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-[1.05fr_1fr]">
      {/* Brand / demo panel */}
      <div className="relative overflow-hidden bg-gradient-to-br from-teal-800 via-teal-700 to-emerald-600 p-6 text-white sm:p-10">
        <div aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-emerald-300/20 blur-3xl" />
        <div className="relative">
          <p className="flex items-center gap-2 text-lg font-bold">
            <img src="/favicon.svg" alt="" className="h-9 w-9 rounded-xl bg-white/15 p-1" />
            Meridian FX
          </p>
          <h1 className="mt-6 text-3xl font-extrabold leading-tight sm:text-4xl">
            {heading ?? "Your forex calendar, unlocked"}
          </h1>
          <p className="mt-3 max-w-md text-sm leading-6 text-teal-50">
            {subheading ?? "Explore the live calendar demo, News and Learn guides free, then create a free account for the member sections."}
          </p>
          <ul className="mt-6 space-y-3 text-sm">
            {[
              "Full economic calendar for 9 currencies with official sources",
              "Daily rule-based signals with the exact rule published",
              "Market overview, central-bank rates and indicator explanations",
              "Personal watchlist and release alerts"
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/20 text-xs font-bold">✓</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-8 text-xs leading-5 text-teal-100">
            Educational information only — not financial advice, and no profit is ever promised.
            {" "}<Link to="/" className="font-semibold underline underline-offset-2">Back to the free demo</Link>
          </p>
        </div>
      </div>

      {/* Form panel */}
      <div className="p-6 sm:p-10">
        {session ? (
          <div className="space-y-4">
            <h2 className="text-2xl font-bold">You are signed in</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Signed in as <strong className="text-slate-900 dark:text-slate-100">{session.user.email}</strong>.
              The member sections are unlocked.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => navigate(destination)}
                className="min-h-12 flex-1 rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white shadow-sm transition hover:bg-teal-800">
                Continue
              </button>
              <button type="button" onClick={() => void client.auth.signOut()}
                className="min-h-12 flex-1 rounded-xl border border-slate-300 px-4 py-3 font-semibold transition hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">
                Sign out
              </button>
            </div>
          </div>
        ) : (
          <>
            <div role="tablist" aria-label="Sign in or create account"
              className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
              {(["signin", "signup"] as const).map((tab) => (
                <button key={tab} type="button" role="tab" aria-selected={mode === tab}
                  onClick={() => { setMode(tab); setNotice(null); }}
                  className={`min-h-12 rounded-xl px-4 py-3 text-sm font-semibold transition ${mode === tab
                    ? "bg-white text-teal-800 shadow dark:bg-slate-900 dark:text-teal-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"}`}>
                  {tab === "signin" ? "Sign in" : "Create account"}
                </button>
              ))}
            </div>
            <h2 className="mt-6 text-2xl font-bold">
              {mode === "signin" ? "Welcome back" : "Create your free account"}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {mode === "signin"
                ? "Sign in to continue to the page you opened."
                : "Free forever. Confirm your email, then the member sections open."}
            </p>

            {notice && (
              <p role={notice.kind === "error" ? "alert" : "status"}
                className={`mt-4 rounded-xl border px-4 py-3 text-sm leading-6 ${noticeStyles[notice.kind]}`}>
                {notice.text}
              </p>
            )}

            <form className="mt-5 space-y-4" onSubmit={(e) => void submit(e)}>
              <div>
                <label htmlFor="auth-email" className="block text-sm font-semibold">Email address</label>
                <input id="auth-email" type="email" required value={email}
                  onChange={(e) => setEmail(e.target.value)} className={inputClass}
                  autoComplete="email" placeholder="you@example.com" inputMode="email" />
              </div>
              <div>
                <label htmlFor="auth-password" className="block text-sm font-semibold">Password</label>
                <div className="relative">
                  <input id="auth-password" type={showPassword ? "text" : "password"} required
                    minLength={mode === "signup" ? 8 : undefined} value={password}
                    onChange={(e) => setPassword(e.target.value)} className={`${inputClass} pr-20`}
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    placeholder={mode === "signup" ? "At least 8 characters" : "Your password"} />
                  <button type="button" onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-1 my-auto min-h-11 rounded-lg px-3 text-sm font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-slate-800">
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                {mode === "signup" && <StrengthMeter password={password} />}
              </div>
              <button type="submit" disabled={busy}
                className="min-h-12 w-full rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60">
                {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create free account"}
              </button>
            </form>

            <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
              <h3 className="text-sm font-bold">Confirm by email</h3>
              <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-400">
                New accounts confirm by email: open the confirmation link we send you.
                If the email shows a 6-digit code, you can enter it here instead.
              </p>
              {awaitingConfirmation && (
                <form className="mt-3 flex gap-2" onSubmit={(e) => void verifyCode(e)}>
                  <label htmlFor="auth-code" className="sr-only">6-digit email confirmation code</label>
                  <input id="auth-code" value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className={`${inputClass} mt-0 text-center text-lg font-bold tracking-[0.35em]`}
                    inputMode="numeric" autoComplete="one-time-code" placeholder="123456"
                    pattern="[0-9]{6}" maxLength={6} />
                  <button type="submit" disabled={busy || code.length !== 6}
                    className="min-h-12 shrink-0 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60">
                    Verify code
                  </button>
                </form>
              )}
              <button type="button" disabled={busy || cooldown > 0}
                onClick={() => void resendConfirmation()}
                className="mt-3 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900 dark:hover:bg-slate-800">
                {cooldown > 0
                  ? `Resend confirmation email (${cooldown}s)`
                  : awaitingConfirmation ? "Send the confirmation email again" : "Resend confirmation email"}
              </button>
            </div>

            <p className="mt-5 text-center text-xs leading-5 text-slate-500 dark:text-slate-400">
              By continuing you agree to our{" "}
              <Link to="/terms" className="underline">Terms</Link> and{" "}
              <Link to="/privacy" className="underline">Privacy Policy</Link>.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

export function AuthPage() {
  usePageTitle("Sign in", "Sign in to Meridian FX to open signals, markets, indicators and your watchlist. News and Learn guides are public.");
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const next = params.get("next") ?? undefined;
  return <AuthExperience next={next} />;
}

/** Homepage banner for signed-out visitors: this is the free live demo. */
export function DemoBanner() {
  const { session, loading } = useAuth();
  if (loading || session || !supabaseConfigured) return null;
  return (
    <section aria-label="Free demo preview"
      className="mb-6 flex flex-col gap-4 rounded-3xl border border-teal-200 bg-gradient-to-r from-teal-50 via-white to-emerald-50 p-5 shadow-sm dark:border-teal-900 dark:from-teal-950 dark:via-slate-900 dark:to-emerald-950 sm:flex-row sm:items-center sm:p-6">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-widest text-teal-700 dark:text-teal-300">
          Free live demo preview
        </p>
        <h2 className="mt-1 text-xl font-extrabold sm:text-2xl">
          Explore the real economic calendar — no account needed
        </h2>
        <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">
          This demo uses real official data, and News and Learn guides are public too.
          Create a free account to unlock Signals, Markets, Indicators and your personal Watchlist.
        </p>
      </div>
      <div className="flex shrink-0 flex-col gap-2 sm:w-52">
        <Link to="/auth?next=/signals"
          className="flex min-h-12 items-center justify-center rounded-xl bg-teal-700 px-4 py-3 text-center font-semibold text-white shadow-sm transition hover:bg-teal-800">
          Create free account
        </Link>
        <Link to="/auth"
          className="flex min-h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-3 text-center font-semibold transition hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:hover:bg-slate-800">
          Sign in
        </Link>
      </div>
    </section>
  );
}
