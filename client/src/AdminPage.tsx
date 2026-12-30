import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CURRENCIES, IMPACTS, formatValue } from "@meridian/shared";
import {
  api, type AdminEvent, type AdminEventInput, type AdminIndicator,
  type AdminNewsInput, type AdminNewsItem
} from "./api";
import { EmptyState, ErrorState, ImpactBadge, LoadingState } from "./components";
import { formatDateTime, usePageTitle } from "./utils";

const inputClass = "mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-800";
const labelClass = "block text-sm font-medium";
const cardClass = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5";
const primaryBtn = "min-h-11 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50";
const ghostBtn = "min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 disabled:opacity-50";

type Tab = "overview" | "data" | "events" | "news" | "indicators" | "users" | "system";
const TABS: Array<[Tab, string]> = [
  ["overview", "Overview"], ["data", "Data & Ingestion"], ["events", "Events"],
  ["news", "News"], ["indicators", "Indicators"], ["users", "Users"], ["system", "System"]
];

function Stat({ value, label, hint }: { value: string; label: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <p className="break-words text-2xl font-bold tabular-nums">{value}</p>
      <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p>
      {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

function Pager({ page, totalPages, total, onPage }: {
  page: number; totalPages: number; total: number; onPage: (page: number) => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      <button type="button" className={ghostBtn} disabled={page <= 1}
        onClick={() => onPage(page - 1)}>← Previous</button>
      <span>Page {page} of {totalPages} · {total} total</span>
      <button type="button" className={ghostBtn} disabled={page >= totalPages}
        onClick={() => onPage(page + 1)}>Next →</button>
    </div>
  );
}

const statusBadge = (status: string) => (
  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
    status === "SUCCESS" || status === "published" || status === "released"
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
      : status === "SKIPPED" || status === "draft" || status === "scheduled"
        ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"}`}>
    {status}
  </span>
);

export function AdminPage() {
  usePageTitle("Admin", "Meridian FX admin panel — overview, data, events, news, indicators, users and system.");
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const isAdmin = me.data?.data.role === "admin";
  const [tab, setTab] = useState<Tab>("overview");
  const [toast, setToast] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  const notify = (text: string) => setToast({ kind: "ok", text });
  const notifyError = (error: Error) => setToast({ kind: "error", text: error.message });
  const invalidate = (...keys: string[]) => {
    for (const key of keys) void queryClient.invalidateQueries({ queryKey: [key] });
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
  };

  const refresh = useMutation({
    mutationFn: api.adminRefresh,
    onSuccess: (result) => {
      notify(result.data.map((r) => `${r.provider}: ${r.status} (${r.recordsProcessed})`).join(" · "));
      invalidate("events", "news");
    },
    onError: notifyError
  });

  if (me.isLoading) return <LoadingState label="Checking admin access" />;
  if (me.isError || !isAdmin) {
    return (
      <section className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <h1 className="text-xl font-bold">Admin access required</h1>
        <p className="mt-2 text-sm">
          Sign in with an admin account. Admins are granted server-side via
          app_metadata role or the profiles table — never from the browser.
        </p>
        <Link className="mt-4 inline-flex min-h-11 items-center underline" to="/auth">Go to sign in</Link>
      </section>
    );
  }

  return (
    <section aria-label="Admin panel" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Admin Panel</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Signed in as {me.data?.data.email ?? "admin"} · real stored data only, missing values show “—”.
          </p>
        </div>
        <button onClick={() => refresh.mutate()} disabled={refresh.isPending} className={primaryBtn}>
          {refresh.isPending ? "Refreshing…" : "Refresh official data now"}
        </button>
      </div>

      <nav aria-label="Admin sections" className="flex gap-2 overflow-x-auto pb-1">
        {TABS.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={tab === value}
            onClick={() => setTab(value)}
            className={`min-h-11 shrink-0 rounded-full px-4 py-2 text-sm font-medium ${
              tab === value
                ? "bg-teal-700 text-white"
                : "border border-slate-300 dark:border-slate-600"}`}>
            {label}
          </button>
        ))}
      </nav>

      {toast && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${
          toast.kind === "ok"
            ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
            : "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100"}`}>
          {toast.text}
        </p>
      )}

      {tab === "overview" && <OverviewTab go={setTab} />}
      {tab === "data" && <DataTab onRefresh={() => refresh.mutate()} refreshing={refresh.isPending} />}
      {tab === "events" && <EventsTab notify={notify} notifyError={notifyError} invalidate={invalidate} />}
      {tab === "news" && <NewsTab notify={notify} notifyError={notifyError} invalidate={invalidate} />}
      {tab === "indicators" && <IndicatorsTab notify={notify} notifyError={notifyError} invalidate={invalidate} />}
      {tab === "users" && <UsersTab myId={me.data?.data.id ?? ""} notify={notify} notifyError={notifyError} invalidate={invalidate} />}
      {tab === "system" && <SystemTab />}
    </section>
  );
}

type TabProps = {
  notify: (text: string) => void;
  notifyError: (error: Error) => void;
  invalidate: (...keys: string[]) => void;
};

// ---------------------------------------------------------------- Overview
function OverviewTab({ go }: { go: (tab: Tab) => void }) {
  const query = useQuery({ queryKey: ["admin", "overview"], queryFn: api.adminOverview });
  if (query.isLoading) return <LoadingState label="Loading overview" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const d = query.data?.data;
  if (!d) return <EmptyState message="No overview data." />;
  return (
    <div className="space-y-5">
      {d.stale && (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          ⚠ Some official data providers are stale or failed their last run — see Data &amp; Ingestion.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat value={String(d.events.total)} label="Calendar events"
          hint={`${d.events.upcoming} upcoming · ${d.events.next7Days} in next 7 days`} />
        <Stat value={String(d.news.total)} label="News items"
          hint={`${d.news.published} published · ${d.news.drafts} drafts`} />
        <Stat value={String(d.indicators.total)} label="Indicators"
          hint={`${d.indicators.observations} observations · ${d.currencies.total} currencies`} />
        <Stat value={String(d.users.total)} label="Registered users"
          hint={`${d.users.admins} admin(s) · ${d.users.profiles} profiles`} />
        <Stat value={d.database} label="Database" hint={d.stale ? "Data stale" : "Data fresh"} />
        <Stat value={d.ads.adsEnabled ? "On" : "Off"} label={`Ads (${d.ads.adNetwork})`}
          hint={Object.entries(d.ads.zonesConfigured)
            .map(([zone, on]) => `${zone}: ${on ? "set" : "—"}`).join(" · ")} />
        <Stat value={String(d.engagement.watchlistItems)} label="Watchlist items"
          hint={`${d.engagement.alertsEnabled} users with alerts on`} />
        <Stat value={d.events.next ? formatDateTime(d.events.next.scheduledAt, "UTC") : "—"}
          label="Next event (UTC)"
          hint={d.events.next ? `${d.events.next.currency} ${d.events.next.title}` : "No upcoming event stored"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-label="Latest news" className={cardClass}>
          <h2 className="font-bold">Latest news</h2>
          {d.news.latest ? (
            <p className="mt-2 text-sm">
              <span className="font-medium">{d.news.latest.title}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                {d.news.latest.sourceName} · {formatDateTime(d.news.latest.publishedAt, "UTC")}
              </span>
            </p>
          ) : <EmptyState message="No published news yet." />}
          <h3 className="mt-4 text-sm font-bold">News by source</h3>
          <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {d.news.bySource.map((row) => (
              <li key={row.sourceName} className="flex justify-between py-1.5">
                <span>{row.sourceName}</span><span className="tabular-nums">{row.count}</span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="Provider summary" className={cardClass}>
          <h2 className="font-bold">Data providers</h2>
          <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {d.ingestion.map((provider) => (
              <li key={provider.provider} className="flex items-center justify-between gap-2 py-1.5">
                <span className="font-medium">{provider.provider}</span>
                {statusBadge(provider.status)}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            {(["events", "news", "indicators", "users", "data", "system"] as Tab[]).map((t) => (
              <button key={t} type="button" className={ghostBtn} onClick={() => go(t)}>
                Open {TABS.find(([value]) => value === t)?.[1]}
              </button>
            ))}
            <Link className={`${ghostBtn} inline-flex items-center`} to="/">View site</Link>
            <Link className={`${ghostBtn} inline-flex items-center`} to="/news">View news</Link>
          </div>
        </section>
      </div>
    </div>
  );
}

// -------------------------------------------------------------------- Data
function DataTab({ onRefresh, refreshing }: { onRefresh: () => void; refreshing: boolean }) {
  const query = useQuery({ queryKey: ["admin", "ingestion"], queryFn: () => api.adminIngestion(50) });
  if (query.isLoading) return <LoadingState label="Loading ingestion status" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const d = query.data?.data;
  if (!d) return <EmptyState message="No ingestion data." />;
  return (
    <div className="space-y-5">
      {d.stale && (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          ⚠ Data is stale: a provider failed or has not finished within the freshness window.
          Stored official data keeps serving visitors until the next successful run.
        </p>
      )}
      <section aria-label="Provider status" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold">Official data providers</h2>
          <button type="button" className={primaryBtn} disabled={refreshing} onClick={onRefresh}>
            {refreshing ? "Refreshing…" : "Refresh official data now"}
          </button>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <tr><th className="py-2 pr-3">Provider</th><th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Last finished (UTC)</th><th className="py-2">Message</th></tr>
            </thead>
            <tbody>
              {d.providers.map((provider) => (
                <tr key={provider.provider} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-3 font-medium">{provider.provider}</td>
                  <td className="py-2 pr-3">{statusBadge(provider.status)}</td>
                  <td className="whitespace-nowrap py-2 pr-3 tabular-nums">
                    {provider.finishedAt ? formatDateTime(provider.finishedAt, "UTC") : "Never run"}</td>
                  <td className="py-2 text-xs text-slate-500 dark:text-slate-400">{provider.message || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-label="Recent ingestion logs" className={cardClass}>
        <h2 className="font-bold">Recent ingestion logs</h2>
        {d.logs.length === 0 && <EmptyState message="No ingestion runs recorded yet." />}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <tr><th className="py-2 pr-3">Started (UTC)</th><th className="py-2 pr-3">Provider</th>
                <th className="py-2 pr-3">Status</th><th className="py-2 pr-3 text-right">Records</th>
                <th className="py-2">Message</th></tr>
            </thead>
            <tbody>
              {d.logs.map((log) => (
                <tr key={log.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="whitespace-nowrap py-2 pr-3 tabular-nums">{formatDateTime(log.startedAt, "UTC")}</td>
                  <td className="py-2 pr-3 font-medium">{log.provider}</td>
                  <td className="py-2 pr-3">{statusBadge(log.status)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{log.recordsProcessed}</td>
                  <td className="py-2 text-xs text-slate-500 dark:text-slate-400">{log.message || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ Events
function EventsTab({ notify, notifyError, invalidate }: TabProps) {
  const indicators = useQuery({ queryKey: ["indicators"], queryFn: api.indicators });
  const [search, setSearch] = useState("");
  const [currency, setCurrency] = useState("");
  const [impact, setImpact] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    indicatorSlug: "", title: "", currency: "USD", impact: "HIGH", scheduledAt: "",
    referencePeriod: "", actual: "", forecast: "", previous: "", unit: "%",
    sourceName: "", sourceUrl: ""
  });

  const params = new URLSearchParams({ page: String(page), pageSize: "25" });
  if (search) params.set("search", search);
  if (currency) params.set("currency", currency);
  if (impact) params.set("impact", impact);
  if (status) params.set("status", status);
  if (from) params.set("from", new Date(from).toISOString());
  if (to) params.set("to", new Date(to).toISOString());
  const query = useQuery({
    queryKey: ["admin", "events", params.toString()],
    queryFn: () => api.adminEvents(params)
  });

  const save = useMutation({
    mutationFn: () => {
      const numberOrNull = (value: string) => (value.trim() === "" ? null : Number(value));
      const body: AdminEventInput = {
        indicatorSlug: form.indicatorSlug || null, title: form.title,
        currency: form.currency, impact: form.impact,
        scheduledAt: new Date(form.scheduledAt).toISOString(),
        referencePeriod: form.referencePeriod || null,
        actual: numberOrNull(form.actual), forecast: numberOrNull(form.forecast),
        forecastSource: form.forecast.trim() ? "Manual forecast (admin)" : null,
        previous: numberOrNull(form.previous), unit: form.unit,
        sourceName: form.sourceName, sourceUrl: form.sourceUrl || null
      };
      return editingId ? api.adminUpdateEvent(editingId, body) : api.adminCreateEvent(body);
    },
    onSuccess: () => { notify(editingId ? "Event updated." : "Event saved."); setEditingId(null); invalidate("events"); },
    onError: notifyError
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.adminDeleteEvent(id),
    onSuccess: () => { notify("Event deleted."); invalidate("events"); },
    onError: notifyError
  });
  const bulkRemove = useMutation({
    mutationFn: () => api.adminBulkDeleteEvents([...selected]),
    onSuccess: (result) => {
      notify(`${result.data.deleted} event(s) deleted.`); setSelected(new Set()); invalidate("events");
    },
    onError: notifyError
  });

  const set = (key: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));
  const edit = (event: AdminEvent) => {
    setEditingId(event.id);
    setForm({
      indicatorSlug: event.indicatorSlug ?? "", title: event.title, currency: event.currency,
      impact: event.impact, scheduledAt: event.scheduledAt.slice(0, 16),
      referencePeriod: event.referencePeriod ?? "",
      actual: event.actual === null ? "" : String(event.actual),
      forecast: event.forecast === null ? "" : String(event.forecast),
      previous: event.previous === null ? "" : String(event.previous),
      unit: event.unit, sourceName: event.sourceName, sourceUrl: event.sourceUrl ?? ""
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <div className="space-y-5">
      <form className={cardClass} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <h2 className="font-bold">{editingId ? "Edit event" : "Add / correct event"}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Indicator
            <select value={form.indicatorSlug} onChange={set("indicatorSlug")} className={inputClass}>
              <option value="">— none —</option>
              {(indicators.data?.data ?? []).map((i) => (
                <option key={i.slug} value={i.slug}>{i.currency} {i.name}</option>))}
            </select></label>
          <label className={labelClass}>Title
            <input required value={form.title} onChange={set("title")} className={inputClass} /></label>
          <label className={labelClass}>Currency
            <select value={form.currency} onChange={set("currency")} className={inputClass}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></label>
          <label className={labelClass}>Impact
            <select value={form.impact} onChange={set("impact")} className={inputClass}>
              {IMPACTS.map((i) => <option key={i} value={i}>{i}</option>)}
            </select></label>
          <label className={labelClass}>Scheduled at (local time, stored UTC)
            <input required type="datetime-local" value={form.scheduledAt} onChange={set("scheduledAt")} className={inputClass} /></label>
          <label className={labelClass}>Reference period (e.g. 2026-12)
            <input value={form.referencePeriod} onChange={set("referencePeriod")} className={inputClass} /></label>
          <label className={labelClass}>Actual (blank = —)
            <input inputMode="decimal" value={form.actual} onChange={set("actual")} className={inputClass} /></label>
          <label className={labelClass}>Forecast (blank = —, manual entry is labeled)
            <input inputMode="decimal" value={form.forecast} onChange={set("forecast")} className={inputClass} /></label>
          <label className={labelClass}>Previous
            <input inputMode="decimal" value={form.previous} onChange={set("previous")} className={inputClass} /></label>
          <label className={labelClass}>Unit
            <input value={form.unit} onChange={set("unit")} className={inputClass} /></label>
          <label className={labelClass}>Source name
            <input required value={form.sourceName} onChange={set("sourceName")} className={inputClass} /></label>
          <label className={labelClass}>Source URL
            <input type="url" value={form.sourceUrl} onChange={set("sourceUrl")} className={inputClass} /></label>
        </div>
        <button disabled={save.isPending} className={`${primaryBtn} mt-4`}>
          {editingId ? "Update event" : "Save event"}</button>
        {editingId && (
          <button type="button" onClick={() => setEditingId(null)} className={`${ghostBtn} ml-3`}>Cancel edit</button>
        )}
      </form>

      <section aria-label="Events manager" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold">Events manager</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ghostBtn}
              onClick={() => void api.adminExportEvents(params).catch(notifyError)}>Export CSV</button>
            <button type="button" className={ghostBtn} disabled={selected.size === 0 || bulkRemove.isPending}
              onClick={() => {
                if (window.confirm(`Delete ${selected.size} selected event(s)? This cannot be undone.`)) bulkRemove.mutate();
              }}>Delete selected ({selected.size})</button>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className={labelClass}>Search title
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={inputClass} /></label>
          <label className={labelClass}>Currency
            <select value={currency} onChange={(e) => { setCurrency(e.target.value); setPage(1); }} className={inputClass}>
              <option value="">All</option>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></label>
          <label className={labelClass}>Impact
            <select value={impact} onChange={(e) => { setImpact(e.target.value); setPage(1); }} className={inputClass}>
              <option value="">All</option>{IMPACTS.map((i) => <option key={i} value={i}>{i}</option>)}
            </select></label>
          <label className={labelClass}>Status
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={inputClass}>
              <option value="">All</option><option value="scheduled">Scheduled</option>
              <option value="released">Released</option><option value="cancelled">Cancelled</option>
            </select></label>
          <label className={labelClass}>From
            <input type="datetime-local" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className={inputClass} /></label>
          <label className={labelClass}>To
            <input type="datetime-local" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className={inputClass} /></label>
        </div>
        {query.isLoading && <LoadingState label="Loading events" />}
        {query.isError && <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />}
        {query.data && query.data.data.length === 0 && <EmptyState message="No events match these filters." />}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <tr><th className="py-2 pr-2"><span className="sr-only">Select</span></th>
                <th className="py-2 pr-3">When (UTC)</th><th className="py-2 pr-3">Cur</th>
                <th className="py-2 pr-3">Event</th><th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3 text-right">Actual</th><th className="py-2 pr-3 text-right">Forecast</th>
                <th className="py-2 pr-3 text-right">Previous</th><th className="py-2">Actions</th></tr>
            </thead>
            <tbody>
              {(query.data?.data ?? []).map((event) => (
                <tr key={event.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-2">
                    <input type="checkbox" aria-label={`Select ${event.title}`}
                      checked={selected.has(event.id)} onChange={() => toggle(event.id)} /></td>
                  <td className="whitespace-nowrap py-2 pr-3 tabular-nums">{formatDateTime(event.scheduledAt, "UTC")}</td>
                  <td className="py-2 pr-3 font-semibold">{event.currency}</td>
                  <td className="py-2 pr-3">{event.title} <ImpactBadge impact={event.impact as "HIGH" | "MEDIUM" | "LOW"} />
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {event.sourceName} · {event.origin}{event.forecastSource ? ` · ${event.forecastSource}` : ""}</span></td>
                  <td className="py-2 pr-3">{statusBadge(event.status)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatValue(event.actual, event.unit)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatValue(event.forecast, event.unit)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatValue(event.previous, event.unit)}</td>
                  <td className="whitespace-nowrap py-2">
                    <button type="button" className="mr-3 font-medium text-teal-800 underline dark:text-teal-300"
                      onClick={() => edit(event)}>Edit</button>
                    <button type="button" disabled={remove.isPending}
                      className="font-medium text-red-700 underline disabled:opacity-50 dark:text-red-300"
                      onClick={() => { if (window.confirm(`Delete "${event.title}"?`)) remove.mutate(event.id); }}>
                      Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {query.data && <Pager page={page} totalPages={query.data.pagination.totalPages}
          total={query.data.pagination.total} onPage={setPage} />}
      </section>
    </div>
  );
}

// -------------------------------------------------------------------- News
function NewsTab({ notify, notifyError, invalidate }: TabProps) {
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("");
  const [currency, setCurrency] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: "", summary: "", body: "", sourceName: "Meridian FX", sourceUrl: "",
    currencies: "USD", status: "published" as "draft" | "published", publishedAt: ""
  });
  const [image, setImage] = useState<{ url: string; publicId: string } | null>(null);

  const params = new URLSearchParams({ page: String(page), pageSize: "25" });
  if (search) params.set("search", search);
  if (source) params.set("source", source);
  if (currency) params.set("currency", currency);
  if (status) params.set("status", status);
  const query = useQuery({
    queryKey: ["admin", "news", params.toString()],
    queryFn: () => api.adminNews(params)
  });

  const save = useMutation({
    mutationFn: () => {
      const body: AdminNewsInput = {
        title: form.title, summary: form.summary, body: form.body,
        sourceName: form.sourceName, sourceUrl: form.sourceUrl || null,
        imageUrl: image?.url ?? null, cloudinaryPublicId: image?.publicId ?? null,
        currencies: form.currencies.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean),
        status: form.status,
        publishedAt: form.publishedAt ? new Date(form.publishedAt).toISOString() : new Date().toISOString()
      };
      return editingId ? api.adminUpdateNews(editingId, body) : api.adminCreateNews(body);
    },
    onSuccess: () => { notify(editingId ? "News updated." : "News saved."); setEditingId(null); invalidate("news"); },
    onError: notifyError
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.adminDeleteNews(id),
    onSuccess: () => { notify("News deleted."); invalidate("news"); },
    onError: notifyError
  });
  const bulkRemove = useMutation({
    mutationFn: () => api.adminBulkDeleteNews([...selected]),
    onSuccess: (result) => {
      notify(`${result.data.deleted} news item(s) deleted.`); setSelected(new Set()); invalidate("news");
    },
    onError: notifyError
  });

  const uploadImage = async (file: File) => {
    const signed = (await api.adminSignUpload(file.type, file.size)).data;
    const formData = new FormData();
    formData.append("file", file);
    formData.append("api_key", signed.apiKey);
    formData.append("timestamp", String(signed.timestamp));
    formData.append("signature", signed.signature);
    formData.append("folder", signed.folder);
    formData.append("public_id", signed.publicId);
    formData.append("allowed_formats", signed.allowedFormats);
    formData.append("overwrite", String(signed.overwrite));
    const response = await fetch(signed.uploadUrl, { method: "POST", body: formData });
    if (!response.ok) throw new Error(`Cloudinary upload failed (${response.status})`);
    const result = (await response.json()) as { secure_url: string; public_id: string };
    setImage({ url: result.secure_url, publicId: result.public_id });
    notify("Image uploaded to Cloudinary.");
  };

  const set = (key: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));
  const edit = (item: AdminNewsItem) => {
    setEditingId(item.id);
    setForm({
      title: item.title, summary: item.summary, body: item.body, sourceName: item.sourceName,
      sourceUrl: item.sourceUrl ?? "", currencies: item.currencies.join(", "),
      status: item.status === "draft" ? "draft" : "published",
      publishedAt: item.publishedAt.slice(0, 16)
    });
    setImage(item.imageUrl ? { url: item.imageUrl, publicId: item.cloudinaryPublicId ?? "" } : null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <div className="space-y-5">
      <form className={cardClass} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <h2 className="font-bold">{editingId ? "Edit news" : "Publish original news"}</h2>
        <div className="mt-4 grid gap-4">
          <label className={labelClass}>Title
            <input required value={form.title} onChange={set("title")} className={inputClass} /></label>
          <label className={labelClass}>Summary
            <textarea value={form.summary} onChange={set("summary")} className={inputClass} rows={2} /></label>
          <label className={labelClass}>Body (original writing only)
            <textarea value={form.body} onChange={set("body")} className={inputClass} rows={6} /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>Source name
              <input required value={form.sourceName} onChange={set("sourceName")} className={inputClass} /></label>
            <label className={labelClass}>Source URL
              <input type="url" value={form.sourceUrl} onChange={set("sourceUrl")} className={inputClass} /></label>
            <label className={labelClass}>Currencies (comma separated)
              <input value={form.currencies} onChange={set("currencies")} className={inputClass} /></label>
            <label className={labelClass}>Status
              <select value={form.status} onChange={set("status")} className={inputClass}>
                <option value="published">Published</option><option value="draft">Draft</option>
              </select></label>
            <label className={labelClass}>Published at (blank = now)
              <input type="datetime-local" value={form.publishedAt} onChange={set("publishedAt")} className={inputClass} /></label>
            <label className={labelClass}>Image (Cloudinary signed upload)
              <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className={inputClass}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadImage(file).catch(notifyError);
                }} /></label>
          </div>
          {image && <img src={image.url} alt="" className="max-h-48 rounded-lg object-cover" />}
        </div>
        <button disabled={save.isPending} className={`${primaryBtn} mt-4`}>
          {editingId ? "Update news" : "Save news"}</button>
        {editingId && (
          <button type="button" onClick={() => setEditingId(null)} className={`${ghostBtn} ml-3`}>Cancel edit</button>
        )}
      </form>

      <section aria-label="News manager" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold">News manager</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ghostBtn}
              onClick={() => void api.adminExportNews(params, "csv").catch(notifyError)}>Export CSV</button>
            <button type="button" className={ghostBtn}
              onClick={() => void api.adminExportNews(params, "json").catch(notifyError)}>Export JSON</button>
            <button type="button" className={ghostBtn} disabled={selected.size === 0 || bulkRemove.isPending}
              onClick={() => {
                if (window.confirm(`Delete ${selected.size} selected news item(s)? This cannot be undone.`)) bulkRemove.mutate();
              }}>Delete selected ({selected.size})</button>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={labelClass}>Search
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={inputClass} /></label>
          <label className={labelClass}>Source
            <select value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }} className={inputClass}>
              <option value="">All sources</option>
              {(query.data?.sources ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
            </select></label>
          <label className={labelClass}>Currency
            <select value={currency} onChange={(e) => { setCurrency(e.target.value); setPage(1); }} className={inputClass}>
              <option value="">All</option>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></label>
          <label className={labelClass}>Status
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={inputClass}>
              <option value="">All</option><option value="published">Published</option>
              <option value="draft">Draft</option>
            </select></label>
        </div>
        {query.isLoading && <LoadingState label="Loading news" />}
        {query.isError && <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />}
        {query.data && query.data.data.length === 0 && <EmptyState message="No news matches these filters." />}
        <ul className="mt-3 divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {(query.data?.data ?? []).map((item) => (
            <li key={item.id} className="flex flex-wrap items-start gap-3 py-3">
              <input type="checkbox" aria-label={`Select ${item.title}`} className="mt-1"
                checked={selected.has(item.id)} onChange={() => toggle(item.id)} />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{item.title}</span> {statusBadge(item.status)}
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  {item.sourceName} · {formatDateTime(item.publishedAt, "UTC")} · {item.origin}
                  {item.currencies.length ? ` · ${item.currencies.join(", ")}` : ""}
                </span>
              </span>
              <span className="whitespace-nowrap">
                <button type="button" className="mr-3 font-medium text-teal-800 underline dark:text-teal-300"
                  onClick={() => edit(item)}>Edit</button>
                <button type="button" disabled={remove.isPending}
                  className="font-medium text-red-700 underline disabled:opacity-50 dark:text-red-300"
                  onClick={() => { if (window.confirm(`Delete news "${item.title}"?`)) remove.mutate(item.id); }}>
                  Delete</button>
              </span>
            </li>
          ))}
        </ul>
        {query.data && <Pager page={page} totalPages={query.data.pagination.totalPages}
          total={query.data.pagination.total} onPage={setPage} />}
      </section>
    </div>
  );
}

// -------------------------------------------------------------- Indicators
function IndicatorsTab({ notify, notifyError, invalidate }: TabProps) {
  const [search, setSearch] = useState("");
  const [currency, setCurrency] = useState("");
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [form, setForm] = useState({
    slug: "", name: "", currency: "USD", impact: "HIGH", unit: "%", frequency: "Monthly",
    relatedPair: "", description: "", whyItMatters: "", sourceName: "", sourceUrl: ""
  });
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (currency) params.set("currency", currency);
  const query = useQuery({
    queryKey: ["admin", "indicators", params.toString()],
    queryFn: () => api.adminIndicators(params)
  });
  const save = useMutation({
    mutationFn: () => editingSlug
      ? api.adminUpdateIndicator(editingSlug, form)
      : api.adminCreateIndicator(form),
    onSuccess: () => {
      notify(editingSlug ? "Indicator updated." : "Indicator added.");
      setEditingSlug(null); invalidate("indicators");
    },
    onError: notifyError
  });
  const remove = useMutation({
    mutationFn: (slug: string) => api.adminDeleteIndicator(slug),
    onSuccess: () => { notify("Indicator deleted."); invalidate("indicators"); },
    onError: notifyError
  });
  const set = (key: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));
  const edit = (indicator: AdminIndicator) => {
    setEditingSlug(indicator.slug);
    setForm({
      slug: indicator.slug, name: indicator.name, currency: indicator.currency,
      impact: indicator.impact, unit: indicator.unit, frequency: indicator.frequency,
      relatedPair: indicator.relatedPair, description: indicator.description,
      whyItMatters: indicator.whyItMatters, sourceName: indicator.sourceName,
      sourceUrl: indicator.sourceUrl
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="space-y-5">
      <form className={cardClass} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <h2 className="font-bold">{editingSlug ? `Edit indicator (${editingSlug})` : "Add indicator"}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Slug (lowercase-with-dashes, cannot change later)
            <input required disabled={editingSlug !== null} pattern="[a-z0-9]+(-[a-z0-9]+)*"
              value={form.slug} onChange={set("slug")} className={inputClass} /></label>
          <label className={labelClass}>Name
            <input required value={form.name} onChange={set("name")} className={inputClass} /></label>
          <label className={labelClass}>Currency
            <select value={form.currency} onChange={set("currency")} className={inputClass}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></label>
          <label className={labelClass}>Impact
            <select value={form.impact} onChange={set("impact")} className={inputClass}>
              {IMPACTS.map((i) => <option key={i} value={i}>{i}</option>)}
            </select></label>
          <label className={labelClass}>Unit
            <input value={form.unit} onChange={set("unit")} className={inputClass} /></label>
          <label className={labelClass}>Frequency
            <input required value={form.frequency} onChange={set("frequency")} className={inputClass} /></label>
          <label className={labelClass}>Related pair
            <input value={form.relatedPair} onChange={set("relatedPair")} className={inputClass} /></label>
          <label className={labelClass}>Source name
            <input required value={form.sourceName} onChange={set("sourceName")} className={inputClass} /></label>
          <label className={`${labelClass} sm:col-span-2`}>Source URL
            <input required type="url" value={form.sourceUrl} onChange={set("sourceUrl")} className={inputClass} /></label>
          <label className={`${labelClass} sm:col-span-2`}>Description (original writing)
            <textarea required value={form.description} onChange={set("description")} className={inputClass} rows={3} /></label>
          <label className={`${labelClass} sm:col-span-2`}>Why it matters (original writing)
            <textarea required value={form.whyItMatters} onChange={set("whyItMatters")} className={inputClass} rows={3} /></label>
        </div>
        <button disabled={save.isPending} className={`${primaryBtn} mt-4`}>
          {editingSlug ? "Update indicator" : "Add indicator"}</button>
        {editingSlug && (
          <button type="button" onClick={() => setEditingSlug(null)} className={`${ghostBtn} ml-3`}>Cancel edit</button>
        )}
      </form>

      <section aria-label="Indicators manager" className={cardClass}>
        <h2 className="font-bold">Indicators manager</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Search name
            <input value={search} onChange={(e) => setSearch(e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>Currency
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
              <option value="">All</option>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></label>
        </div>
        {query.isLoading && <LoadingState label="Loading indicators" />}
        {query.isError && <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />}
        {query.data && query.data.data.length === 0 && <EmptyState message="No indicators match these filters." />}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <tr><th className="py-2 pr-3">Indicator</th><th className="py-2 pr-3">Latest</th>
                <th className="py-2 pr-3 text-right">Observations</th><th className="py-2 pr-3 text-right">Events</th>
                <th className="py-2 pr-3">Provider</th><th className="py-2">Actions</th></tr>
            </thead>
            <tbody>
              {(query.data?.data ?? []).map((indicator) => (
                <tr key={indicator.slug} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-3">
                    <span className="font-semibold">{indicator.currency}</span> {indicator.name}{" "}
                    <ImpactBadge impact={indicator.impact as "HIGH" | "MEDIUM" | "LOW"} />
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {indicator.slug} · {indicator.frequency} · {indicator.sourceName}</span></td>
                  <td className="whitespace-nowrap py-2 pr-3 tabular-nums">
                    {indicator.latestValue === null ? "—" : formatValue(indicator.latestValue, indicator.unit)}
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {indicator.latestPeriod ?? "no observations"}</span></td>
                  <td className="py-2 pr-3 text-right tabular-nums">{indicator.observationsCount}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{indicator.eventsCount}</td>
                  <td className="py-2 pr-3">{indicator.provider}</td>
                  <td className="whitespace-nowrap py-2">
                    <button type="button" className="mr-3 font-medium text-teal-800 underline dark:text-teal-300"
                      onClick={() => edit(indicator)}>Edit</button>
                    <button type="button" disabled={remove.isPending}
                      className="font-medium text-red-700 underline disabled:opacity-50 dark:text-red-300"
                      onClick={() => {
                        if (window.confirm(
                          `Delete indicator "${indicator.name}"? Its ${indicator.observationsCount} observation(s) are deleted too; events stay but lose the link.`)) {
                          remove.mutate(indicator.slug);
                        }
                      }}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------- Users
function UsersTab({ myId, notify, notifyError, invalidate }: TabProps & { myId: string }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: "25" });
  if (search) params.set("search", search);
  const query = useQuery({
    queryKey: ["admin", "users", params.toString()],
    queryFn: () => api.adminUsers(params)
  });
  const setRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: "user" | "admin" }) => api.adminSetUserRole(id, role),
    onSuccess: (result) => {
      notify(`Role updated to ${result.data.role}. The user may need to sign in again to see the change.`);
      invalidate();
    },
    onError: notifyError
  });
  return (
    <section aria-label="Users manager" className={cardClass}>
      <h2 className="font-bold">Users</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Registered accounts from Supabase Auth. Emails are visible to admins only;
        passwords are never shown. You cannot remove your own admin role.
      </p>
      <label className={`${labelClass} mt-4 max-w-sm`}>Search email
        <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={inputClass} /></label>
      {query.isLoading && <LoadingState label="Loading users" />}
      {query.isError && <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />}
      {query.data && query.data.data.length === 0 && <EmptyState message="No users match this search." />}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <tr><th className="py-2 pr-3">Email</th><th className="py-2 pr-3">Role</th>
              <th className="py-2 pr-3">Email confirmed</th><th className="py-2 pr-3">Joined (UTC)</th>
              <th className="py-2 pr-3">Last sign-in (UTC)</th><th className="py-2 pr-3 text-right">Watchlist</th>
              <th className="py-2">Action</th></tr>
          </thead>
          <tbody>
            {(query.data?.data ?? []).map((user) => (
              <tr key={user.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-2 pr-3 font-medium">{user.email ?? "—"}
                  {user.id === myId && <span className="ml-2 text-xs text-slate-500">(you)</span>}</td>
                <td className="py-2 pr-3">{statusBadge(user.role === "admin" ? "SUCCESS" : "SKIPPED")}
                  <span className="ml-2">{user.role}</span></td>
                <td className="py-2 pr-3">{user.emailConfirmed ? "Yes" : "No"}</td>
                <td className="whitespace-nowrap py-2 pr-3 tabular-nums">{formatDateTime(user.createdAt, "UTC")}</td>
                <td className="whitespace-nowrap py-2 pr-3 tabular-nums">
                  {user.lastSignInAt ? formatDateTime(user.lastSignInAt, "UTC") : "Never"}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{user.watchlistCount}</td>
                <td className="whitespace-nowrap py-2">
                  {user.role === "admin" ? (
                    <button type="button" disabled={user.id === myId || setRole.isPending}
                      className="font-medium text-red-700 underline disabled:opacity-50 dark:text-red-300"
                      onClick={() => {
                        if (window.confirm(`Remove admin role from ${user.email ?? user.id}?`)) {
                          setRole.mutate({ id: user.id, role: "user" });
                        }
                      }}>Make user</button>
                  ) : (
                    <button type="button" disabled={setRole.isPending}
                      className="font-medium text-teal-800 underline disabled:opacity-50 dark:text-teal-300"
                      onClick={() => {
                        if (window.confirm(`Give admin role to ${user.email ?? user.id}? Admins can edit all site content.`)) {
                          setRole.mutate({ id: user.id, role: "admin" });
                        }
                      }}>Make admin</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {query.data && <Pager page={page} totalPages={query.data.pagination.totalPages}
        total={query.data.pagination.total} onPage={setPage} />}
    </section>
  );
}

// ------------------------------------------------------------------ System
function SystemTab() {
  const query = useQuery({ queryKey: ["admin", "system"], queryFn: api.adminSystem });
  if (query.isLoading) return <LoadingState label="Loading system status" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const d = query.data?.data;
  if (!d) return <EmptyState message="No system data." />;
  const configuredLabels: Record<string, string> = {
    databaseUrl: "Database connection (DATABASE_URL)",
    supabaseUrl: "Supabase URL",
    supabaseAnonKey: "Supabase publishable key",
    supabaseServiceRoleKey: "Supabase secret key (server only)",
    cloudinary: "Cloudinary image uploads",
    cronSecret: "Daily ingestion cron secret",
    beaApiKey: "BEA API key (optional)",
    blsApiKey: "BLS API key (optional)",
    googleSiteVerificationMeta: "Search Console meta token (optional)"
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section aria-label="Site status" className={cardClass}>
        <h2 className="font-bold">Site status (read-only)</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt>Site URL</dt>
            <dd className="break-all font-medium">{d.siteUrl}</dd></div>
          <div className="flex justify-between gap-3"><dt>Environment</dt><dd className="font-medium">{d.nodeEnv}</dd></div>
          <div className="flex justify-between gap-3"><dt>Database</dt><dd className="font-medium">{d.database}</dd></div>
          <div className="flex justify-between gap-3"><dt>Version</dt><dd className="font-medium">{d.version ?? "—"}</dd></div>
          <div className="flex justify-between gap-3"><dt>Deployed commit</dt><dd className="font-medium">{d.commit ?? "—"}</dd></div>
          <div className="flex justify-between gap-3"><dt>Licensed price feed</dt>
            <dd className="font-medium">{d.priceFeedConfigured ? "Configured" : "Not configured (chart hidden)"}</dd></div>
          <div className="flex justify-between gap-3"><dt>Ads</dt>
            <dd className="font-medium">{d.ads.adsEnabled ? `On (${d.ads.adNetwork})` : "Off"}</dd></div>
          <div className="flex justify-between gap-3"><dt>Ad zones set</dt>
            <dd className="font-medium">{Object.entries(d.ads.zonesConfigured)
              .map(([zone, on]) => `${zone}: ${on ? "set" : "—"}`).join(" · ")}</dd></div>
          <div className="flex justify-between gap-3"><dt>Ingestion interval</dt>
            <dd className="font-medium">{d.ingestion.intervalMinutes} min · stale after {d.ingestion.staleAfterHours}h</dd></div>
          <div><dt>Providers</dt>
            <dd className="mt-1 font-medium">{d.ingestion.providers.join(", ")}</dd></div>
        </dl>
      </section>
      <section aria-label="Configuration checks" className={cardClass}>
        <h2 className="font-bold">Configuration checks</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Configured or not only — secret values are never shown here or sent to the browser.
          Changes are made in Vercel environment variables, then redeploy.
        </p>
        <ul className="mt-3 divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {Object.entries(d.configured).map(([key, on]) => (
            <li key={key} className="flex items-center justify-between gap-3 py-2">
              <span>{configuredLabels[key] ?? key}</span>
              {statusBadge(on ? "SUCCESS" : "SKIPPED")}
              <span className="sr-only">{on ? "configured" : "not configured"}</span>
            </li>
          ))}
        </ul>
        <h3 className="mt-5 font-bold">SEO links</h3>
        <ul className="mt-2 space-y-1 text-sm">
          <li><a className="underline" href={d.seo.sitemap} target="_blank" rel="noreferrer">Sitemap.xml</a></li>
          <li><a className="underline" href={d.seo.robots} target="_blank" rel="noreferrer">Robots.txt</a></li>
          <li><a className="underline" href={d.seo.feed} target="_blank" rel="noreferrer">RSS feed</a></li>
          <li>Search Console verification file ({d.seo.searchConsoleVerificationFile}):{" "}
            <strong>{d.seo.searchConsoleVerificationFilePresent ? "present" : "missing"}</strong>
            {" "}— never delete it.</li>
        </ul>
      </section>
    </div>
  );
}
