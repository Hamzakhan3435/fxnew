import type {
  AlertPreferenceDTO, EventDTO, HistoryPoint, IndicatorDTO, IngestionStatus, NewsDTO
} from "@meridian/shared";
import { accessToken } from "./supabase";

const BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await accessToken();
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {})
    }
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export interface EventsResponse {
  data: EventDTO[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  ingestion: IngestionStatus[];
  stale: boolean;
}

export interface AdminEventInput {
  indicatorSlug: string | null;
  title: string;
  currency: string;
  impact: string;
  scheduledAt: string;
  referencePeriod: string | null;
  actual: number | null;
  forecast: number | null;
  forecastSource: string | null;
  previous: number | null;
  unit: string;
  sourceName: string;
  sourceUrl: string | null;
}

export interface AdminNewsInput {
  title: string;
  summary: string;
  body: string;
  sourceName: string;
  sourceUrl: string | null;
  imageUrl: string | null;
  cloudinaryPublicId: string | null;
  currencies: string[];
  status: "draft" | "published";
  publishedAt: string;
}

export interface SignedUpload {
  uploadUrl: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId: string;
  allowedFormats: string;
  overwrite: boolean;
  maxBytes: number;
}

export interface SignalDTO {
  instrument: string; label: string; bias: "BULLISH" | "BEARISH" | "NEUTRAL";
  score: number; lastValue: number; lastDate: string;
  change1dPct: number | null; change5dPct: number | null;
  sma10: number | null; sma20: number | null; rsi14: number | null;
  momentum10Pct: number | null; support20: number | null; resistance20: number | null;
  invalidation: string; reasons: string[];
  history: Array<{ date: string; value: number }>;
  sourceName: string; sourceUrl: string;
}

export interface SignalsResponse {
  data: SignalDTO[];
  currencyStrength: Array<{ currency: string; changePct: number | null; lastDate: string | null }>;
  generatedAt: string; errors: string[]; disclaimer: string;
}

export interface CentralBankRate {
  slug: string; name: string; currency: string;
  rate: number | null; previousRate: number | null;
  period: string | null; sourceName: string;
}

export interface AdminOverview {
  generatedAt: string; database: string; stale: boolean;
  events: { total: number; upcoming: number; next7Days: number;
    next: { id: string; title: string; currency: string; impact: string; scheduledAt: string } | null };
  news: { total: number; published: number; drafts: number;
    latest: { id: string; title: string; sourceName: string; publishedAt: string } | null;
    bySource: Array<{ sourceName: string; count: number }> };
  indicators: { total: number; observations: number };
  currencies: { total: number };
  users: { total: number; profiles: number; admins: number };
  engagement: { watchlistItems: number; alertsEnabled: number };
  ingestion: Array<{ provider: string; status: string; finishedAt: string | null; stale: boolean; message: string }>;
  ads: { adsEnabled: boolean; adNetwork: string; zonesConfigured: Record<string, boolean>; adsenseConfigured: boolean };
}
export interface AdminEvent {
  id: string; title: string; currency: string; impact: string; scheduledAt: string;
  referencePeriod: string | null; actual: number | null; forecast: number | null;
  forecastSource: string | null; previous: number | null; unit: string; status: string;
  sourceName: string; sourceUrl: string | null; indicatorSlug: string | null; origin: string;
}
export interface AdminNewsItem {
  id: string; title: string; summary: string; body: string; sourceName: string;
  sourceUrl: string | null; imageUrl: string | null; cloudinaryPublicId: string | null;
  currencies: string[]; status: string; publishedAt: string; origin: string;
}
export interface AdminIndicator {
  id: string; slug: string; name: string; currency: string; impact: string; unit: string;
  frequency: string; relatedPair: string; description: string; whyItMatters: string;
  sourceName: string; sourceUrl: string; provider: string; observationsCount: number;
  eventsCount: number; latestPeriod: string | null; latestValue: number | null;
}
export interface AdminUser {
  id: string; email: string | null; displayName: string | null; role: "user" | "admin";
  emailConfirmed: boolean; lastSignInAt: string | null; createdAt: string; watchlistCount: number;
}
export interface AdminSystem {
  siteUrl: string; nodeEnv: string; database: string;
  priceFeedConfigured: boolean; cloudinaryConfigured: boolean;
  configured: Record<string, boolean>;
  ingestion: { intervalMinutes: number; staleAfterHours: number; providers: string[] };
  ads: AdminOverview["ads"];
  seo: { sitemap: string; robots: string; feed: string;
    searchConsoleVerificationFile: string; searchConsoleVerificationFilePresent: boolean };
  version: string | null; commit: string | null;
}
export interface PageInfo { page: number; pageSize: number; total: number; totalPages: number }

async function download(path: string, filename: string): Promise<void> {
  const token = await accessToken();
  const response = await fetch(`${BASE}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {}
  });
  if (!response.ok) throw new Error(`Export failed (${response.status})`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export const api = {
  signals: () => request<SignalsResponse>("/signals"),
  centralBankRates: () => request<{ data: CentralBankRate[] }>("/central-bank-rates"),
  events: (params: URLSearchParams) => request<EventsResponse>(`/events?${params.toString()}`),
  event: (id: string) => request<{ data: EventDTO }>(`/events/${id}`),
  history: (id: string) =>
    request<{ data: HistoryPoint[]; relatedPair: string; priceFeedConfigured: boolean }>(
      `/events/${id}/history`
    ),
  indicators: () => request<{ data: IndicatorDTO[] }>("/indicators"),
  indicator: (slug: string) => request<{ data: IndicatorDTO }>(`/indicators/${slug}`),
  indicatorHistory: (slug: string) =>
    request<{
      data: HistoryPoint[];
      indicator: { slug: string; name: string; currency: string; unit: string; sourceName: string };
    }>(`/indicators/${slug}/history`),
  news: (page = 1, pageSize = 20) =>
    request<{ data: NewsDTO[]; pagination: { page: number; pageSize: number; total: number } }>(
      `/news?page=${page}&pageSize=${pageSize}`
    ),
  me: () => request<{ data: { id: string; email: string | null; role: "user" | "admin" } }>("/me"),
  watchlist: () => request<{ data: EventDTO[] }>("/watchlist"),
  addWatchlist: (eventId: string) =>
    request("/watchlist", { method: "POST", body: JSON.stringify({ eventId }) }),
  removeWatchlist: (eventId: string) =>
    request("/watchlist", { method: "DELETE", body: JSON.stringify({ eventId }) }),
  alerts: () => request<{ data: AlertPreferenceDTO }>("/alerts"),
  saveAlerts: (value: AlertPreferenceDTO) =>
    request<{ data: AlertPreferenceDTO }>("/alerts", { method: "PUT", body: JSON.stringify(value) }),
  adminCreateEvent: (body: AdminEventInput) =>
    request<{ data: { id: string } }>("/admin/events", { method: "POST", body: JSON.stringify(body) }),
  adminUpdateEvent: (id: string, body: AdminEventInput) =>
    request<{ data: { id: string } }>(`/admin/events/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  adminDeleteEvent: (id: string) => request(`/admin/events/${id}`, { method: "DELETE" }),
  adminCreateNews: (body: AdminNewsInput) =>
    request<{ data: { id: string } }>("/admin/news", { method: "POST", body: JSON.stringify(body) }),
  adminUpdateNews: (id: string, body: AdminNewsInput) =>
    request<{ data: { id: string } }>(`/admin/news/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  adminDeleteNews: (id: string) => request(`/admin/news/${id}`, { method: "DELETE" }),
  adminSignUpload: (contentType: string, sizeBytes: number) =>
    request<{ data: SignedUpload }>("/admin/uploads/sign", {
      method: "POST", body: JSON.stringify({ contentType, sizeBytes })
    }),
  adminRefresh: () =>
    request<{ data: Array<{ provider: string; status: string; recordsProcessed: number; message: string }> }>(
      "/admin/refresh", { method: "POST", body: "{}" }
    ),
  adminOverview: () => request<{ data: AdminOverview }>("/admin/overview"),
  adminIngestion: (limit = 50) =>
    request<{ data: {
      stale: boolean;
      providers: AdminOverview["ingestion"];
      logs: Array<{ id: string; provider: string; status: string; message: string;
        recordsProcessed: number; startedAt: string; finishedAt: string | null }>;
    } }>(`/admin/ingestion?limit=${limit}`),
  adminEvents: (params: URLSearchParams) =>
    request<{ data: AdminEvent[]; pagination: PageInfo }>(`/admin/events?${params.toString()}`),
  adminBulkDeleteEvents: (ids: string[]) =>
    request<{ data: { deleted: number } }>("/admin/events/bulk-delete",
      { method: "POST", body: JSON.stringify({ ids }) }),
  adminExportEvents: (params: URLSearchParams) =>
    download(`/admin/events/export.csv?${params.toString()}`, "meridian-events.csv"),
  adminNews: (params: URLSearchParams) =>
    request<{ data: AdminNewsItem[]; sources: string[]; pagination: PageInfo }>(
      `/admin/news?${params.toString()}`),
  adminBulkDeleteNews: (ids: string[]) =>
    request<{ data: { deleted: number } }>("/admin/news/bulk-delete",
      { method: "POST", body: JSON.stringify({ ids }) }),
  adminExportNews: (params: URLSearchParams, format: "csv" | "json") =>
    download(`/admin/news/export?format=${format}&${params.toString()}`, `meridian-news.${format}`),
  adminIndicators: (params: URLSearchParams) =>
    request<{ data: AdminIndicator[] }>(`/admin/indicators?${params.toString()}`),
  adminCreateIndicator: (body: Record<string, string>) =>
    request<{ data: { slug: string } }>("/admin/indicators",
      { method: "POST", body: JSON.stringify(body) }),
  adminUpdateIndicator: (slug: string, body: Record<string, string>) =>
    request<{ data: { slug: string } }>(`/admin/indicators/${slug}`,
      { method: "PUT", body: JSON.stringify(body) }),
  adminDeleteIndicator: (slug: string) =>
    request(`/admin/indicators/${slug}`, { method: "DELETE" }),
  adminUsers: (params: URLSearchParams) =>
    request<{ data: AdminUser[]; pagination: PageInfo }>(`/admin/users?${params.toString()}`),
  adminSetUserRole: (id: string, role: "user" | "admin") =>
    request<{ data: { id: string; role: string } }>(`/admin/users/${id}/role`,
      { method: "PUT", body: JSON.stringify({ role }) }),
  adminSystem: () => request<{ data: AdminSystem }>("/admin/system")
};
