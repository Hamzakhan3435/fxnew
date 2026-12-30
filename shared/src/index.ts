import { z } from "zod";

export const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "CNY"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];
export const IMPACTS = ["HIGH", "MEDIUM", "LOW"] as const;
export type Impact = (typeof IMPACTS)[number];
export const SESSIONS = ["LONDON", "NEW_YORK"] as const;
export type Session = (typeof SESSIONS)[number];

export const impactSchema = z.enum(IMPACTS);
export const currencySchema = z.enum(CURRENCIES);
export const sessionSchema = z.enum(SESSIONS);

export interface EventDTO {
  id: string;
  title: string;
  description: string;
  currency: CurrencyCode;
  impact: Impact;
  scheduledAt: string;
  referencePeriod: string | null;
  actual: number | null;
  forecast: number | null;
  forecastSource: string | null;
  previous: number | null;
  unit: string;
  relatedPair: string;
  priceReactionPips: number | null;
  status: "scheduled" | "released" | "cancelled";
  sourceName: string;
  sourceUrl: string | null;
  indicatorSlug: string | null;
}

export interface IndicatorDTO {
  slug: string;
  name: string;
  currency: CurrencyCode;
  impact: Impact;
  unit: string;
  frequency: string;
  relatedPair: string;
  description: string;
  whyItMatters: string;
  sourceName: string;
  sourceUrl: string;
}

export interface NewsDTO {
  id: string;
  title: string;
  summary: string;
  body: string;
  sourceName: string;
  sourceUrl: string | null;
  imageUrl: string | null;
  currencies: string[];
  publishedAt: string;
}

export interface HistoryPoint {
  period: string;
  periodStart: string;
  value: number;
  forecast: number | null;
  priceReactionPips: number | null;
}

export interface AlertPreferenceDTO {
  enabled: boolean;
  minutesBefore: number;
  impacts: Impact[];
  currencies: CurrencyCode[];
}

export interface IngestionStatus {
  provider: string;
  status: "SUCCESS" | "FAILED" | "SKIPPED" | "NEVER_RUN";
  finishedAt: string | null;
  stale: boolean;
  message: string;
}

/** Normalized record produced by every EconomicDataProvider adapter. */
export const providerEventSchema = z.object({
  externalUid: z.string().min(1).max(300),
  indicatorSlug: z.string().min(1).max(120).nullable(),
  title: z.string().min(1).max(300),
  currency: currencySchema,
  impact: impactSchema,
  scheduledAt: z.string().datetime(),
  referencePeriod: z.string().max(50).nullable(),
  actual: z.number().finite().nullable(),
  forecast: z.number().finite().nullable(),
  forecastSource: z.string().max(200).nullable(),
  previous: z.number().finite().nullable(),
  unit: z.string().max(30),
  sourceName: z.string().min(1).max(200),
  sourceUrl: z.string().url().nullable()
});
export type ProviderEvent = z.infer<typeof providerEventSchema>;

export const providerObservationSchema = z.object({
  indicatorSlug: z.string().min(1).max(120),
  period: z.string().min(1).max(50),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  value: z.number().finite(),
  sourceName: z.string().min(1).max(200),
  sourceUrl: z.string().url().nullable()
});
export type ProviderObservation = z.infer<typeof providerObservationSchema>;

export const providerNewsSchema = z.object({
  externalUid: z.string().min(1).max(500),
  title: z.string().min(1).max(500),
  summary: z.string().max(2000),
  sourceName: z.string().min(1).max(200),
  sourceUrl: z.string().url().nullable(),
  currencies: z.array(currencySchema),
  publishedAt: z.string().datetime()
});
export type ProviderNews = z.infer<typeof providerNewsSchema>;

export const providerPayloadSchema = z.object({
  events: z.array(providerEventSchema),
  observations: z.array(providerObservationSchema),
  news: z.array(providerNewsSchema),
  // Non-fatal source problems (e.g. a schedule feed with no upcoming
  // releases) that must surface in ingestion logs/health, never silently.
  warnings: z.array(z.string().max(500)).default([])
});
export type ProviderPayload = z.infer<typeof providerPayloadSchema>;

export interface EventFilters {
  currencies: CurrencyCode[];
  impacts: Impact[];
  from?: string;
  to?: string;
  session?: Session;
  search?: string;
}

export function filterEvents<T extends Pick<EventDTO, "currency" | "impact" | "scheduledAt" | "title">>(
  events: T[],
  filters: EventFilters
): T[] {
  const search = filters.search?.trim().toLowerCase();
  return events.filter((event) => {
    const at = new Date(event.scheduledAt).getTime();
    if (filters.currencies.length && !filters.currencies.includes(event.currency)) return false;
    if (filters.impacts.length && !filters.impacts.includes(event.impact)) return false;
    if (filters.from && at < new Date(filters.from).getTime()) return false;
    if (filters.to && at > new Date(filters.to).getTime()) return false;
    if (filters.session && !isInSession(new Date(event.scheduledAt), filters.session)) return false;
    if (search && !`${event.title} ${event.currency}`.toLowerCase().includes(search)) return false;
    return true;
  });
}

export const SESSION_TIMEZONES: Record<Session, string> = {
  LONDON: "Europe/London",
  NEW_YORK: "America/New_York"
};

/** Session is 08:00-17:00 in the financial centre's local time, DST included via IANA rules. */
export function isInSession(date: Date, session: Session): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SESSION_TIMEZONES[session],
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const minutes = hour * 60 + minute;
  return minutes >= 8 * 60 && minutes < 17 * 60;
}

function timezoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Convert a local wall-clock time in an IANA zone to the correct UTC instant. */
export function zonedTimeToUtc(dateKey: string, hour: number, minute: number, timeZone: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let utc = guess - timezoneOffsetMs(new Date(guess), timeZone);
  utc = guess - timezoneOffsetMs(new Date(utc), timeZone);
  return new Date(utc);
}

export function sessionWindowUtc(dateKey: string, session: Session): { start: Date; end: Date } {
  const tz = SESSION_TIMEZONES[session];
  return { start: zonedTimeToUtc(dateKey, 8, 0, tz), end: zonedTimeToUtc(dateKey, 17, 0, tz) };
}

export function formatValue(value: number | null, unit: string): string {
  if (value === null || Number.isNaN(value)) return "—";
  const formatted = Math.abs(value) >= 1000
    ? value.toLocaleString("en-US", { maximumFractionDigits: 0 })
    : value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return unit === "%" ? `${formatted}%` : unit ? `${formatted}${unit}` : formatted;
}

/** Optimized Cloudinary delivery URL (f_auto/q_auto + width cap). */
export function cloudinaryOptimized(url: string | null, width = 1200): string | null {
  if (!url) return null;
  const marker = "/image/upload/";
  const index = url.indexOf(marker);
  if (index === -1) return url;
  return `${url.slice(0, index + marker.length)}f_auto,q_auto,w_${width},c_limit/${url.slice(index + marker.length)}`;
}

// ------------------------------------------------------------------ ads
// Two ad networks are supported, selected by env (VITE_AD_NETWORK):
// "adsense" (default, existing behaviour) or "adsterra". Ads stay OFF
// until the owner enables them AND supplies her own approved codes AND
// the visitor accepts cookies. No codes are bundled with the app.
export const AD_POSITIONS = ["header", "sidebar", "infeed", "mobile", "native"] as const;
export type AdPosition = (typeof AD_POSITIONS)[number];
export type AdNetwork = "adsense" | "adsterra";

export function parseAdNetwork(value: string | null | undefined): AdNetwork {
  return value?.trim().toLowerCase() === "adsterra" ? "adsterra" : "adsense";
}

/**
 * An Adsterra zone is configured as the full https script URL from the
 * publisher's own ad code. Two formats exist in the wild: the classic
 * ".../<key>/invoke.js" URL and the newer ".../<number>/<key>" URL with
 * no file extension (seen in the publisher dashboard 2026-12-28). Only
 * https URLs in one of those shapes, with a real hostname and no
 * embedded credentials, are accepted, so a typo or a javascript:/data:
 * value can never become a script tag.
 */
export function isValidAdScriptUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || !url.hostname.includes(".")
      || url.username || url.password) return false;
    const parts = url.pathname.split("/").filter(Boolean);
    if (url.pathname.toLowerCase().endsWith(".js")) return parts.length >= 2;
    return parts.length === 2
      && /^\d+$/.test(parts[0])
      && /^[a-f0-9]{16,}$/i.test(parts[1]);
  } catch {
    return false;
  }
}

/**
 * Zone key from an Adsterra script URL: the segment before invoke.js in
 * the classic format, or the final segment in the newer format.
 */
export function adsterraZoneKey(scriptUrl: string): string | null {
  try {
    const parts = new URL(scriptUrl).pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    return parts[parts.length - 1].toLowerCase().endsWith(".js")
      ? parts[parts.length - 2]
      : parts[parts.length - 1];
  } catch {
    return null;
  }
}

export interface AdGateInput {
  enabled: boolean;
  consent: boolean;
  network: AdNetwork;
  adsenseClientId?: string | null;
  adsenseSlotId?: string | null;
  adsterraScriptUrl?: string | null;
}

/** Single source of truth for whether an ad script may load at all. */
export function shouldLoadAd(input: AdGateInput): boolean {
  if (!input.enabled || !input.consent) return false;
  if (input.network === "adsterra") return isValidAdScriptUrl(input.adsterraScriptUrl);
  return Boolean(input.adsenseClientId && input.adsenseSlotId);
}

// ---------------------------------------------------------------- sharing
export interface ShareLink { label: string; href: string }

/** Organic share-intent links (no tracking, no auto-posting). */
export function buildShareLinks(url: string, title: string): ShareLink[] {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  return [
    { label: "WhatsApp", href: `https://wa.me/?text=${t}%20${u}` },
    { label: "Telegram", href: `https://t.me/share/url?url=${u}&text=${t}` },
    { label: "X", href: `https://twitter.com/intent/tweet?url=${u}&text=${t}` },
    { label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${u}` }
  ];
}

// ------------------------------------------------------- calendar fallback
export type CalendarEmptyFallback = "none" | "upcoming" | "hint";

export interface CalendarEmptyInput {
  /** True only for the untouched default view (This Week, no filters). */
  isDefaultView: boolean;
  /** Events in the currently selected range/filter combination. */
  resultCount: number;
  /** Upcoming events (from now) matching the same filters, if known. */
  upcomingCount: number;
}

/**
 * Decide what an empty calendar shows. Quiet weeks (e.g. late December)
 * must not make the homepage look broken when real upcoming events exist:
 * the untouched default view falls back to an "Upcoming events" section,
 * while explicit filter choices keep an honest empty state plus a
 * next-event hint. Never invents events: with nothing upcoming either,
 * the plain empty state stands.
 */
export function calendarEmptyFallback(input: CalendarEmptyInput): CalendarEmptyFallback {
  if (input.resultCount > 0 || input.upcomingCount <= 0) return "none";
  return input.isDefaultView ? "upcoming" : "hint";
}

// ------------------------------------------------------------ auth gating
/**
 * Demo-first access model (owner request 2026-12-30): the homepage calendar
 * is a public live demo with real official data, and News and Learn guides
 * are public for indexing and ad impressions. Signals, Markets, Watchlist,
 * Indicators, event pages and Admin ask the visitor to sign in / create a
 * free account first. Legal/static pages and the auth page itself stay public.
 */
export const GATED_PATH_PREFIXES = [
  "/signals", "/markets", "/watchlist", "/indicators", "/events", "/admin"
] as const;

export function isGatedPath(pathname: string): boolean {
  return GATED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Only same-site paths may be used as a post-login destination, so an
 * attacker-supplied ?next= can never bounce a freshly signed-in user to an
 * external site. Falls back to the watchlist (the signed-in home).
 */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/watchlist";
  }
  if (value === "/auth" || value.startsWith("/auth?") || value.startsWith("/auth#")) {
    return "/watchlist";
  }
  return value;
}

export interface PasswordStrength {
  /** 0 (empty) to 4 (strong). */
  score: number;
  label: "Too short" | "Weak" | "Fair" | "Good" | "Strong";
  hint: string;
}

/** Honest, local-only password guidance; never sent anywhere. */
export function passwordStrength(password: string): PasswordStrength {
  if (password.length < 8) {
    return { score: password.length === 0 ? 0 : 1, label: "Too short", hint: "Use at least 8 characters." };
  }
  let score = 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  score = Math.min(4, score);
  const labels = ["Too short", "Weak", "Fair", "Good", "Strong"] as const;
  const hints = [
    "Use at least 8 characters.",
    "Add length, numbers or symbols to make it harder to guess.",
    "Longer passwords with a mix of cases and numbers are stronger.",
    "Good password. A symbol or extra length makes it even stronger.",
    "Strong password."
  ] as const;
  return { score, label: labels[score], hint: hints[score] };
}
