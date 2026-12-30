import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "./Auth";
import {
  adsterraZoneKey, buildShareLinks, parseAdNetwork, shouldLoadAd,
  type AdPosition, type Impact
} from "@meridian/shared";

export type { AdPosition };

const SLOT_ENV: Partial<Record<AdPosition, string | undefined>> = {
  header: import.meta.env.VITE_ADSENSE_SLOT_HEADER,
  sidebar: import.meta.env.VITE_ADSENSE_SLOT_SIDEBAR,
  infeed: import.meta.env.VITE_ADSENSE_SLOT_INFEED,
  mobile: import.meta.env.VITE_ADSENSE_SLOT_MOBILE
};

const ZONE_ENV: Record<AdPosition, string | undefined> = {
  header: import.meta.env.VITE_ADSTERRA_HEADER,
  sidebar: import.meta.env.VITE_ADSTERRA_SIDEBAR,
  infeed: import.meta.env.VITE_ADSTERRA_INFEED,
  mobile: import.meta.env.VITE_ADSTERRA_MOBILE,
  native: import.meta.env.VITE_ADSTERRA_NATIVE
};

// Runtime public config (/config.js) wins over build-time VITE_* values so
// ads can be enabled from host env vars + redeploy on container deployments
// where Docker build args may not be passed. Publisher/slot/zone IDs are
// public by design; no codes are bundled with the app.
const runtimeConfig = () =>
  (typeof window !== "undefined" ? window.__MERIDIAN_CONFIG__ : undefined);

const AD_HEIGHT: Record<AdPosition, string> = {
  header: "min-h-[90px]", sidebar: "min-h-[250px]", infeed: "min-h-[120px]",
  mobile: "min-h-[100px]", native: "min-h-[120px]"
};

// Standard Adsterra display-banner sizes per placement. The zone the owner
// creates in her Adsterra account should match these sizes (see
// docs/TRAFFIC.md); native banners size themselves.
const ADSTERRA_SIZE: Partial<Record<AdPosition, { width: number; height: number }>> = {
  header: { width: 728, height: 90 },
  sidebar: { width: 300, height: 250 },
  infeed: { width: 468, height: 60 },
  mobile: { width: 320, height: 50 }
};

export function hasConsent(): boolean {
  return localStorage.getItem("meridian-cookie-consent") === "accepted";
}

function useConsent(): boolean {
  const [consent, setConsent] = useState(hasConsent);
  useEffect(() => {
    const listener = () => setConsent(hasConsent());
    window.addEventListener("meridian-consent", listener);
    return () => window.removeEventListener("meridian-consent", listener);
  }, []);
  return consent;
}

/**
 * Ad slot for the configured network (VITE_AD_NETWORK=adsense|adsterra).
 * Renders nothing in production when ads are disabled, a labeled
 * placeholder in development, and loads no ad script before cookie
 * consent or without the owner's own approved codes. Space is reserved
 * up front so enabling ads causes no layout shift on any screen size.
 * Only in-page banner/native placements are supported — no popunder or
 * social-bar overlays, by design (see docs/TRAFFIC.md).
 */
export function AdSlot({ position, className = "" }: { position: AdPosition; className?: string }) {
  const runtime = runtimeConfig();
  const enabled = runtime?.adsEnabled ?? import.meta.env.VITE_ADS_ENABLED === "true";
  const network = runtime?.adNetwork ?? parseAdNetwork(import.meta.env.VITE_AD_NETWORK);
  const clientId = runtime?.adsenseClientId ?? import.meta.env.VITE_ADSENSE_CLIENT_ID;
  const slotId = runtime?.adsenseSlots?.[position] ?? SLOT_ENV[position];
  const zoneUrl = runtime?.adsterraZones?.[position] ?? ZONE_ENV[position];
  const nativeContainer = runtime?.adsterraNativeContainer
    ?? import.meta.env.VITE_ADSTERRA_NATIVE_CONTAINER;
  const consent = useConsent();
  const containerRef = useRef<HTMLDivElement>(null);
  const load = shouldLoadAd({
    enabled, consent, network,
    adsenseClientId: clientId, adsenseSlotId: slotId, adsterraScriptUrl: zoneUrl
  });

  useEffect(() => {
    if (!load) return;
    if (network === "adsense") {
      const existing = document.querySelector<HTMLScriptElement>("script[data-adsbygoogle]");
      if (!existing) {
        const script = document.createElement("script");
        script.async = true;
        script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId ?? "")}`;
        script.crossOrigin = "anonymous";
        script.dataset.adsbygoogle = "true";
        document.head.appendChild(script);
      }
      try {
        (window.adsbygoogle = window.adsbygoogle ?? []).push({});
      } catch {
        // Ad blockers may prevent loading; the reserved space stays empty.
      }
      return;
    }
    // Adsterra: append the zone's own script inside this slot's
    // container, once. Banner zones read window.atOptions (key + size);
    // native zones render into their container element.
    const container = containerRef.current;
    if (!container || !zoneUrl) return;
    if (container.querySelector(`script[data-adsterra="${position}"]`)) return;
    const size = ADSTERRA_SIZE[position];
    if (size) {
      window.atOptions = {
        key: adsterraZoneKey(zoneUrl) ?? "",
        format: "iframe", height: size.height, width: size.width, params: {}
      };
    }
    const script = document.createElement("script");
    script.async = true;
    script.src = zoneUrl;
    script.dataset.adsterra = position;
    container.appendChild(script);
  }, [load, network, clientId, zoneUrl, position]);

  if (!enabled) {
    if (import.meta.env.PROD) return null;
    return (
      <div aria-label={`Advertisement placeholder (${position})`}
        className={`${AD_HEIGHT[position]} flex items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-100 text-xs tracking-wide text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 ${className}`}>
        Advertisement placeholder — {position} (ads disabled)
      </div>
    );
  }
  if (!load) {
    return <div aria-hidden="true" className={`${AD_HEIGHT[position]} ${className}`} />;
  }
  if (network === "adsterra") {
    return (
      <div aria-label="Advertisement"
        className={`${AD_HEIGHT[position]} flex items-start justify-center overflow-hidden ${className}`}>
        <div ref={containerRef} className="max-w-full overflow-hidden"
          {...(position === "native" && nativeContainer ? { id: nativeContainer } : {})} />
      </div>
    );
  }
  return (
    <div aria-label="Advertisement" className={`${AD_HEIGHT[position]} overflow-hidden ${className}`}>
      <ins className="adsbygoogle block" style={{ display: "block" }}
        data-ad-client={clientId ?? undefined} data-ad-slot={slotId ?? undefined}
        data-ad-format="auto" data-full-width-responsive="true" />
    </div>
  );
}

/** Organic share buttons (WhatsApp/Telegram/X/Facebook + copy link). */
export function ShareButtons({ title, path }: { title: string; path?: string }) {
  const [copied, setCopied] = useState(false);
  const url = typeof window !== "undefined"
    ? `${window.location.origin}${path ?? window.location.pathname}` : (path ?? "/");
  const links = buildShareLinks(url, title);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const btn = "flex min-h-11 items-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800";
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Share this page">
      <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Share:</span>
      {links.map((link) => (
        <a key={link.label} href={link.href} target="_blank" rel="noreferrer" className={btn}>{link.label}</a>
      ))}
      <button type="button" onClick={() => void copy()} className={btn}>
        {copied ? "Link copied" : "Copy link"}
      </button>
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
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => choose("accepted")} className="min-h-11 flex-1 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 sm:flex-none">Accept</button>
        <button onClick={() => choose("rejected")} className="min-h-11 flex-1 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800 sm:flex-none">Reject</button>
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
      <button onClick={onRetry} className="mt-3 min-h-11 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800">Retry</button>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [dark, setDark] = useState(() => localStorage.getItem("meridian-theme") === "dark");
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("meridian-theme", dark ? "dark" : "light");
  }, [dark]);
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-teal-700 text-white" : "hover:bg-slate-200 dark:hover:bg-slate-800"}`;
  const links = (
    <>
      <NavLink to="/" end className={navClass}>Calendar</NavLink>
      <NavLink to="/news" className={navClass}>News</NavLink>
      <NavLink to="/signals" className={navClass}>Signals</NavLink>
      <NavLink to="/markets" className={navClass}>Markets</NavLink>
      <NavLink to="/learn" className={navClass}>Learn</NavLink>
      <NavLink to="/watchlist" className={navClass}>Watchlist</NavLink>
      <NavLink to="/indicators" className={navClass}>Indicators</NavLink>
      <NavLink to="/auth" className={navClass}>{session ? "Account" : "Sign in"}</NavLink>
    </>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Skip to content</a>
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 py-2 sm:gap-3 sm:px-4 sm:py-3">
          <Link to="/" className="flex min-h-11 items-center gap-2 text-lg font-bold">
            <img src="/favicon.svg" alt="" className="h-8 w-8 shrink-0 rounded-lg" />
            Meridian FX
          </Link>
          <nav aria-label="Primary" className="ml-auto hidden items-center gap-1 lg:flex">{links}</nav>
          <button onClick={() => setDark((v) => !v)} aria-label="Toggle dark theme"
            className="ml-auto min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 lg:ml-0">
            {dark ? "Light" : "Dark"}
          </button>
          <button onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-300 text-xl leading-none dark:border-slate-600 lg:hidden">
            {menuOpen ? "✕" : "☰"}
          </button>
        </div>
        {menuOpen && (
          <nav aria-label="Primary mobile"
            className="grid grid-cols-2 gap-1 border-t border-slate-200 px-3 py-2 dark:border-slate-800 sm:grid-cols-4 lg:hidden">
            {links}
          </nav>
        )}
        <div className="mx-auto max-w-7xl px-3 pb-3 sm:px-4">
          <AdSlot position="header" />
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-4 sm:py-6">{children}</main>
      <footer className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto max-w-7xl space-y-3 px-3 py-6 text-sm text-slate-600 dark:text-slate-400 sm:px-4">
          <nav aria-label="Footer" className="flex flex-wrap gap-x-4">
            <Link className="flex min-h-11 items-center underline" to="/signals">Daily Signals</Link>
            <Link className="flex min-h-11 items-center underline" to="/markets">Market Overview</Link>
            <Link className="flex min-h-11 items-center underline" to="/learn">Learn</Link>
            <Link className="flex min-h-11 items-center underline" to="/about">About</Link>
            <Link className="flex min-h-11 items-center underline" to="/privacy">Privacy Policy</Link>
            <Link className="flex min-h-11 items-center underline" to="/terms">Terms</Link>
            <Link className="flex min-h-11 items-center underline" to="/contact">Contact</Link>
            <Link className="flex min-h-11 items-center underline" to="/disclaimer">Risk Disclaimer</Link>
            <a className="flex min-h-11 items-center underline" href="/feed.xml">RSS Feed</a>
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
