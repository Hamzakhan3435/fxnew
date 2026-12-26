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
    )
};
