import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import type { Impact } from "@meridian/shared";

export type AdPosition = "header" | "sidebar" | "infeed" | "mobile";

const SLOT_ENV: Record<AdPosition, string | undefined> = {
  header: import.meta.env.VITE_ADSENSE_SLOT_HEADER,
  sidebar: import.meta.env.VITE_ADSENSE_SLOT_SIDEBAR,
  infeed: import.meta.env.VITE_ADSENSE_SLOT_INFEED,
  mobile: import.meta.env.VITE_ADSENSE_SLOT_MOBILE
};

// Runtime public config (/config.js) wins over build-time VITE_* values so
// ads can be enabled from host env vars + redeploy on container deployments
// where Docker build args may not be passed. Publisher/slot IDs are public.
const runtimeConfig = () =>
  (typeof window !== "undefined" ? window.__MERIDIAN_CONFIG__ : undefined);

const AD_HEIGHT: Record<AdPosition, string> = {
  header: "min-h-[90px]", sidebar: "min-h-[250px]", infeed: "min-h-[120px]", mobile: "min-h-[100px]"
};

export function hasConsent(): boolean {
  return localStorage.getItem("meridian-cookie-consent") === "accepted";
}

/**
 * Google AdSense slot. Renders nothing when ads are disabled, a labeled
 * placeholder in development, and loads no ad script before cookie consent.
 * AdSense approval is required and not guaranteed.
 */
export function AdSlot({ position, className = "" }: { position: AdPosition; className?: string }) {
  const runtime = runtimeConfig();
  const enabled = runtime?.adsEnabled ?? import.meta.env.VITE_ADS_ENABLED === "true";
  const clientId = runtime?.adsenseClientId ?? import.meta.env.VITE_ADSENSE_CLIENT_ID;
  const slotId = runtime?.adsenseSlots?.[position] ?? SLOT_ENV[position];
  const [consent, setConsent] = useState(hasConsent);

  useEffect(() => {
    const listener = () => setConsent(hasConsent());
    window.addEventListener("meridian-consent", listener);
    return () => window.removeEventListener("meridian-consent", listener);
  }, []);

  useEffect(() => {
    if (!enabled || !consent || !clientId || !slotId) return;
    const existing = document.querySelector<HTMLScriptElement>("script[data-adsbygoogle]");
    if (!existing) {
      const script = document.createElement("script");
      script.async = true;
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
      script.crossOrigin = "anonymous";
      script.dataset.adsbygoogle = "true";
      document.head.appendChild(script);
    }
    try {
      (window.adsbygoogle = window.adsbygoogle ?? []).push({});
    } catch {
      // Ad blockers may prevent loading; the reserved space stays empty.
    }
  }, [enabled, consent, clientId, slotId]);

  if (!enabled) {
    if (import.meta.env.PROD) return null;
    return (
      <div aria-label={`Advertisement placeholder (${position})`}
        className={`${AD_HEIGHT[position]} flex items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-100 text-xs tracking-wide text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 ${className}`}>
        Advertisement placeholder — {position} (ads disabled)
      </div>
    );
  }
  if (!consent || !clientId || !slotId) {
    return <div aria-hidden="true" className={`${AD_HEIGHT[position]} ${className}`} />;
  }
  return (
    <div aria-label="Advertisement" className={`${AD_HEIGHT[position]} overflow-hidden ${className}`}>
      <ins className="adsbygoogle block" style={{ display: "block" }}
        data-ad-client={clientId} data-ad-slot={slotId}
        data-ad-format="auto" data-full-width-responsive="true" />
    </div>
  );
}

export function CookieConsent() {
  const [visible, setVisible] = useState(() => !localStorage.getItem("meridian-cookie-consent"));
  if (!visible) return null;
  const choose = (value: "accepted" | "rejected") => {
    localStorage.setItem("meridian-cookie-consent", value);
    window.dispatchEvent(new Event("meridian-consent"));
    setVisible(false);
  };
  return (
    <div role="dialog" aria-label="Cookie consent"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900">
      <p className="text-sm">
        We use cookies for analytics and, with your consent, advertising. Visitors in some regions
        require a Google-certified consent management platform before personalised ads can run. See our{" "}
        <Link className="font-medium text-teal-700 underline dark:text-teal-300" to="/privacy">Privacy Policy</Link>.
      </p>
      <div className="mt-3 flex gap-2">
        <button onClick={() => choose("accepted")} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800">Accept</button>
        <button onClick={() => choose("rejected")} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">Reject</button>
      </div>
    </div>
  );
}

export function ImpactBadge({ impact }: { impact: Impact }) {
  const styles: Record<Impact, string> = {
    HIGH: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
    MEDIUM: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
    LOW: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
  };
  const label = impact === "HIGH" ? "High" : impact === "MEDIUM" ? "Medium" : "Low";
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${styles[impact]}`}>{label}</span>;
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2 py-6">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <p className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-slate-500 dark:border-slate-700 dark:text-slate-400">{message}</p>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-6 text-center dark:border-red-900 dark:bg-red-950">
      <p className="font-medium text-red-800 dark:text-red-200">{message}</p>
      <button onClick={onRetry} className="mt-3 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800">Retry</button>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(() => localStorage.getItem("meridian-theme") === "dark");
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("meridian-theme", dark ? "dark" : "light");
  }, [dark]);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-teal-700 text-white" : "hover:bg-slate-200 dark:hover:bg-slate-800"}`;

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Skip to content</a>
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 text-lg font-bold">
            <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-lg" />
            Meridian FX
          </Link>
          <nav aria-label="Primary" className="ml-auto flex items-center gap-1">
            <NavLink to="/" end className={navClass}>Calendar</NavLink>
            <NavLink to="/news" className={navClass}>News</NavLink>
            <NavLink to="/signals" className={navClass}>Signals</NavLink>
            <NavLink to="/markets" className={navClass}>Markets</NavLink>
            <NavLink to="/learn" className={navClass}>Learn</NavLink>
            <NavLink to="/watchlist" className={navClass}>Watchlist</NavLink>
            <NavLink to="/indicators" className={navClass}>Indicators</NavLink>
            <NavLink to="/auth" className={navClass}>Sign in</NavLink>
            <button onClick={() => setDark((v) => !v)} aria-label="Toggle dark theme"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-600">
              {dark ? "Light" : "Dark"}
            </button>
          </nav>
        </div>
        <div className="mx-auto max-w-7xl px-4 pb-3">
          <AdSlot position="header" />
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
      <footer className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto max-w-7xl space-y-3 px-4 py-6 text-sm text-slate-600 dark:text-slate-400">
          <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-2">
            <Link className="underline" to="/signals">Daily Signals</Link>
            <Link className="underline" to="/markets">Market Overview</Link>
            <Link className="underline" to="/learn">Learn</Link>
            <Link className="underline" to="/about">About</Link>
            <Link className="underline" to="/privacy">Privacy Policy</Link>
            <Link className="underline" to="/terms">Terms</Link>
            <Link className="underline" to="/contact">Contact</Link>
            <Link className="underline" to="/disclaimer">Risk Disclaimer</Link>
          </nav>
          <p>
            Trading foreign exchange carries a high level of risk and may not be suitable for all investors.
            Economic data is attributed to its official source on every event; forecasts are shown only where a licensed or editorial source exists.
          </p>
          <p>© {new Date().getFullYear()} Meridian FX. All times stored in UTC.</p>
        </div>
      </footer>
      <CookieConsent />
    </div>
  );
}
