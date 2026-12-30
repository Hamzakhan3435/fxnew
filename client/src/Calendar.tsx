import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";
import { CURRENCIES, IMPACTS, calendarEmptyFallback, formatValue, type EventDTO } from "@meridian/shared";
import { api } from "./api";
import { AdSlot, EmptyState, ErrorState, ImpactBadge, LoadingState } from "./components";
import { Hero, IndicatorCharts, SessionCards, SignalsTeaser, StatsBar } from "./HomeExtras";
import { DemoBanner } from "./Auth";
import { TIMEZONES, formatDateKey, formatDateLabel, formatDateTime, formatTime, usePageTitle } from "./utils";

type Preset = "today" | "tomorrow" | "week" | "next-week" | "upcoming" | "custom" | "all";

function presetRange(preset: Preset): { from?: string; to?: string } {
  const now = new Date();
  const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);
  const today = startOfDay(now);
  const monday = addDays(today, -((today.getUTCDay() + 6) % 7));
  switch (preset) {
    case "today": return { from: today.toISOString(), to: addDays(today, 1).toISOString() };
    case "tomorrow": return { from: addDays(today, 1).toISOString(), to: addDays(today, 2).toISOString() };
    case "week": return { from: monday.toISOString(), to: addDays(monday, 7).toISOString() };
    case "next-week": return { from: addDays(monday, 7).toISOString(), to: addDays(monday, 14).toISOString() };
    case "upcoming": return { from: now.toISOString() };
    default: return {};
  }
}

function toggleValue(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}

export function CalendarPage() {
  usePageTitle("Forex Economic Calendar", "High-impact forex economic events with actual, forecast and previous values.");
  const [params, setParams] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const preset = (params.get("preset") as Preset | null) ?? "week";
  const currencies = params.getAll("currency");
  const impacts = params.getAll("impact");
  const session = params.get("session") ?? "";
  const search = params.get("search") ?? "";
  const timeZone = params.get("tz") ?? "UTC-5";
  const page = Number(params.get("page") ?? "1");

  const update = (mutate: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params);
    mutate(next);
    setParams(next, { replace: true });
  };

  const apiParams = useMemo(() => {
    const result = new URLSearchParams();
    currencies.forEach((v) => result.append("currency", v));
    impacts.forEach((v) => result.append("impact", v));
    const range = preset === "custom"
      ? { from: params.get("from") ?? undefined, to: params.get("to") ?? undefined }
      : presetRange(preset);
    if (range.from) result.set("from", range.from);
    if (range.to) result.set("to", range.to);
    if (session) result.set("session", session);
    if (search) result.set("search", search);
    result.set("page", String(page));
    result.set("pageSize", "200");
    return result;
  }, [params.toString(), preset, session, search, page]);

  const eventsQuery = useQuery({
    queryKey: ["events", apiParams.toString()],
    queryFn: () => api.events(apiParams)
  });
  const newsQuery = useQuery({ queryKey: ["news", "sidebar"], queryFn: () => api.news(1, 5) });

  // Quiet-week fallback: the untouched default view (This Week, no filters)
  // must not look empty when real upcoming events exist. Explicit filter
  // choices keep an honest empty state with a next-event hint instead.
  const isDefaultView = !params.has("preset") && currencies.length === 0 && impacts.length === 0
    && !session && !search && page <= 1;
  const rangeEmpty = eventsQuery.data !== undefined && eventsQuery.data.data.length === 0;
  const upcomingParams = useMemo(() => {
    const result = new URLSearchParams();
    currencies.forEach((v) => result.append("currency", v));
    impacts.forEach((v) => result.append("impact", v));
    if (session) result.set("session", session);
    if (search) result.set("search", search);
    result.set("from", new Date().toISOString());
    result.set("page", "1");
    result.set("pageSize", "10");
    return result;
  }, [params.toString()]);
  const upcomingQuery = useQuery({
    queryKey: ["events", "upcoming-fallback", upcomingParams.toString()],
    queryFn: () => api.events(upcomingParams),
    enabled: rangeEmpty && preset !== "upcoming" && preset !== "all"
  });
  const upcomingEvents = upcomingQuery.data?.data ?? [];
  const fallback = calendarEmptyFallback({
    isDefaultView,
    resultCount: eventsQuery.data?.data.length ?? 0,
    upcomingCount: upcomingQuery.data?.pagination.total ?? 0
  });
  const nextEvent = upcomingEvents[0];

  const chipClass = (active: boolean) =>
    `min-h-11 rounded-full border px-3 py-2 text-sm font-medium ${active
      ? "border-teal-700 bg-teal-700 text-white"
      : "border-slate-300 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"}`;

  return (
    <>
      <DemoBanner />
      <Hero />
      <StatsBar />
      <SessionCards />
      <SignalsTeaser />
      <IndicatorCharts />
    <div className="mt-10 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section aria-label="Economic calendar" className="min-w-0">
        <h2 className="text-2xl font-bold">Forex Economic Calendar</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Scheduled economic releases from official sources. Forecast shows "—" where no
          licensed consensus is available; it is never estimated or invented.
        </p>
        {eventsQuery.data?.stale && (
          <p role="status" className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            Data may be stale: an official source has not refreshed successfully recently.
            Showing the last stored official values.
          </p>
        )}

        <form className="mt-4 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
          onSubmit={(e) => e.preventDefault()}>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Date preset">
            {([
              ["today", "Today"], ["tomorrow", "Tomorrow"], ["week", "This Week"],
              ["next-week", "Next Week"], ["upcoming", "Upcoming"], ["custom", "Custom"], ["all", "All"]
            ] as Array<[Preset, string]>).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={preset === value} className={chipClass(preset === value)}
                onClick={() => update((next) => { next.set("preset", value); next.delete("page"); })}>
                {label}
              </button>
            ))}
          </div>

          {preset === "custom" && (
            <div className="flex flex-wrap gap-3">
              <label className="w-full text-sm sm:w-auto">From
                <input type="datetime-local" className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-2 py-2 dark:border-slate-600 dark:bg-slate-800 sm:ml-2 sm:mt-0 sm:inline-block sm:w-auto"
                  onChange={(e) => update((next) => {
                    if (e.target.value) next.set("from", new Date(e.target.value).toISOString());
                    else next.delete("from");
                  })} />
              </label>
              <label className="w-full text-sm sm:w-auto">To
                <input type="datetime-local" className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-2 py-2 dark:border-slate-600 dark:bg-slate-800 sm:ml-2 sm:mt-0 sm:inline-block sm:w-auto"
                  onChange={(e) => update((next) => {
                    if (e.target.value) next.set("to", new Date(e.target.value).toISOString());
                    else next.delete("to");
                  })} />
              </label>
            </div>
          )}

          <fieldset>
            <legend className="text-sm font-semibold">Currency</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {CURRENCIES.map((currency) => (
                <button key={currency} type="button" aria-pressed={currencies.includes(currency)}
                  className={chipClass(currencies.includes(currency))}
                  onClick={() => update((next) => {
                    next.delete("currency");
                    toggleValue(currencies, currency).forEach((v) => next.append("currency", v));
                    next.delete("page");
                  })}>
                  {currency}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-semibold">Impact</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {IMPACTS.map((impact) => (
                <button key={impact} type="button" aria-pressed={impacts.includes(impact)}
                  className={chipClass(impacts.includes(impact))}
                  onClick={() => update((next) => {
                    next.delete("impact");
                    toggleValue(impacts, impact).forEach((v) => next.append("impact", v));
                    next.delete("page");
                  })}>
                  {impact.charAt(0) + impact.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-3">
            <label className="w-full text-sm font-semibold sm:w-auto">Search
              <input value={search} placeholder="e.g. CPI" aria-label="Search events"
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal dark:border-slate-600 dark:bg-slate-800 sm:ml-2 sm:mt-0 sm:inline-block sm:w-auto"
                onChange={(e) => update((next) => {
                  if (e.target.value) next.set("search", e.target.value); else next.delete("search");
                  next.delete("page");
                })} />
            </label>
            <label className="w-full text-sm font-semibold sm:w-auto">Session
              <select value={session} aria-label="Trading session"
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal dark:border-slate-600 dark:bg-slate-800 sm:ml-2 sm:mt-0 sm:inline-block sm:w-auto"
                onChange={(e) => update((next) => {
                  if (e.target.value) next.set("session", e.target.value); else next.delete("session");
                  next.delete("page");
                })}>
                <option value="">All sessions</option>
                <option value="LONDON">London 08:00–17:00</option>
                <option value="NEW_YORK">New York 08:00–17:00</option>
              </select>
            </label>
            <label className="w-full text-sm font-semibold sm:w-auto">Timezone
              <select value={timeZone} aria-label="Display timezone"
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal dark:border-slate-600 dark:bg-slate-800 sm:ml-2 sm:mt-0 sm:inline-block sm:w-auto"
                onChange={(e) => update((next) => next.set("tz", e.target.value))}>
                {TIMEZONES.map((tz) => <option key={tz.value} value={tz.value}>{tz.label}</option>)}
              </select>
            </label>
          </div>
        </form>

        <div className="mt-4">
          {eventsQuery.isLoading && <LoadingState label="Loading events" />}
          {eventsQuery.isError && (
            <ErrorState message={eventsQuery.error.message} onRetry={() => void eventsQuery.refetch()} />
          )}
          {rangeEmpty && upcomingQuery.isLoading && (
            <LoadingState label="Checking upcoming events" />
          )}
          {rangeEmpty && fallback === "upcoming" && nextEvent && (
            <div className="space-y-4">
              <p role="status" className="rounded-lg bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-900 dark:bg-teal-950 dark:text-teal-200">
                No events scheduled this week — here are the next upcoming events.
                Next up: {nextEvent.currency} {nextEvent.title},{" "}
                {formatDateTime(nextEvent.scheduledAt, timeZone)}.
              </p>
              <h3 className="text-lg font-bold">Upcoming events</h3>
              <EventGroups events={upcomingEvents} timeZone={timeZone} onSelect={setSelectedId} />
              <button type="button" className={chipClass(false)}
                onClick={() => update((next) => { next.set("preset", "upcoming"); next.delete("page"); })}>
                View all upcoming events
              </button>
            </div>
          )}
          {rangeEmpty && fallback === "hint" && nextEvent && (
            <div className="space-y-3">
              <EmptyState message="No events match these filters in the selected range." />
              <p role="status" className="rounded-lg bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-900 dark:bg-teal-950 dark:text-teal-200">
                Next matching event: {nextEvent.currency} {nextEvent.title},{" "}
                {formatDateTime(nextEvent.scheduledAt, timeZone)}.
              </p>
              <button type="button" className={chipClass(false)}
                onClick={() => update((next) => { next.set("preset", "upcoming"); next.delete("page"); })}>
                View upcoming events
              </button>
            </div>
          )}
          {rangeEmpty && fallback === "none" && !upcomingQuery.isLoading && (
            <EmptyState message="No events match these filters. Try widening the date range or clearing a filter." />
          )}
          {eventsQuery.data && eventsQuery.data.data.length > 0 && (
            <EventGroups events={eventsQuery.data.data} timeZone={timeZone} onSelect={setSelectedId} />
          )}
          {eventsQuery.data && eventsQuery.data.pagination.totalPages > 1 && (
            <nav aria-label="Calendar pages" className="mt-4 flex items-center gap-3 text-sm">
              <button disabled={page <= 1} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 disabled:opacity-40 dark:border-slate-600"
                onClick={() => update((next) => next.set("page", String(page - 1)))}>Previous</button>
              <span>Page {page} of {eventsQuery.data.pagination.totalPages}</span>
              <button disabled={page >= eventsQuery.data.pagination.totalPages}
                className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 disabled:opacity-40 dark:border-slate-600"
                onClick={() => update((next) => next.set("page", String(page + 1)))}>Next</button>
            </nav>
          )}
          <AdSlot position="mobile" className="mt-6 lg:hidden" />
        </div>
      </section>

      <aside className="min-w-0 space-y-6" aria-label="Market news sidebar">
        <AdSlot position="sidebar" className="hidden lg:flex" />
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-bold">Latest market news</h2>
          {newsQuery.isLoading && <LoadingState label="Loading news" />}
          {newsQuery.isError && <p className="mt-2 text-sm text-red-700 dark:text-red-300">{newsQuery.error.message}</p>}
          <ul className="mt-3 space-y-4">
            {(newsQuery.data?.data ?? []).map((item) => (
              <li key={item.id}>
                <p className="text-sm font-medium">{item.title}</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {item.sourceName} · {formatDateTime(item.publishedAt, timeZone)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </aside>

      {selectedId && (
        <EventDrawer eventId={selectedId} timeZone={timeZone} onClose={() => setSelectedId(null)} />
      )}
    </div>
    </>
  );
}


/** Day-grouped event list: cards on mobile, table on md+ (shared by the
 * main calendar and the quiet-week upcoming-events fallback). */
function EventGroups({ events, timeZone, onSelect }: {
  events: EventDTO[]; timeZone: string; onSelect: (id: string) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, EventDTO[]>();
    for (const event of events) {
      const key = formatDateKey(event.scheduledAt, timeZone);
      map.set(key, [...(map.get(key) ?? []), event]);
    }
    return [...map.entries()];
  }, [events, timeZone]);
  return (
    <>
      {groups.map(([dateKey, dayEvents], groupIndex) => (
        <div key={dateKey}>
          <h2 className="mt-6 text-base font-bold">
            {formatDateLabel(dayEvents[0].scheduledAt, timeZone)}
          </h2>
          <ul className="mt-2 space-y-2 md:hidden">
            {dayEvents.map((event) => (
              <li key={event.id} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="tabular-nums text-slate-600 dark:text-slate-400">{formatTime(event.scheduledAt, timeZone)}</span>
                  <span className="font-bold">{event.currency}</span>
                  <ImpactBadge impact={event.impact} />
                </div>
                <button className="mt-1 flex min-h-11 items-center text-left font-medium text-teal-800 underline-offset-2 hover:underline dark:text-teal-300"
                  onClick={() => onSelect(event.id)}>
                  {event.title}
                </button>
                <dl className="grid grid-cols-3 gap-2 text-center text-sm">
                  <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
                    <dt className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Actual</dt>
                    <dd className="font-bold tabular-nums">{formatValue(event.actual, event.unit)}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
                    <dt className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Forecast</dt>
                    <dd className="font-bold tabular-nums">{formatValue(event.forecast, event.unit)}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
                    <dt className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Previous</dt>
                    <dd className="font-bold tabular-nums">{formatValue(event.previous, event.unit)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
          <div className="mt-2 hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 md:block">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th scope="col" className="px-3 py-2">Time ({timeZone})</th>
                  <th scope="col" className="px-3 py-2">Currency</th>
                  <th scope="col" className="px-3 py-2">Impact</th>
                  <th scope="col" className="px-3 py-2">Event</th>
                  <th scope="col" className="px-3 py-2 text-right">Actual</th>
                  <th scope="col" className="px-3 py-2 text-right">Forecast</th>
                  <th scope="col" className="px-3 py-2 text-right">Previous</th>
                </tr>
              </thead>
              <tbody>
                {dayEvents.map((event) => (
                  <tr key={event.id} className="border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatTime(event.scheduledAt, timeZone)}</td>
                    <td className="px-3 py-2 font-semibold">{event.currency}</td>
                    <td className="px-3 py-2"><ImpactBadge impact={event.impact} /></td>
                    <td className="px-3 py-2">
                      <button className="text-left font-medium text-teal-800 underline-offset-2 hover:underline dark:text-teal-300"
                        onClick={() => onSelect(event.id)}>
                        {event.title}
                      </button>
                    </td>
                    <td className={`px-3 py-2 text-right tabular-nums ${event.actual !== null && event.forecast !== null
                      ? event.actual >= event.forecast ? "font-bold text-emerald-700 dark:text-emerald-300" : "font-bold text-red-700 dark:text-red-300"
                      : ""}`}>
                      {formatValue(event.actual, event.unit)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatValue(event.forecast, event.unit)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatValue(event.previous, event.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {groupIndex === 0 && <AdSlot position="infeed" className="mt-4" />}
        </div>
      ))}

    </>
  );
}

function EventDrawer({ eventId, timeZone, onClose }: { eventId: string; timeZone: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const eventQuery = useQuery({ queryKey: ["event", eventId], queryFn: () => api.event(eventId) });
  const historyQuery = useQuery({ queryKey: ["history", eventId], queryFn: () => api.history(eventId) });
  const watchlistQuery = useQuery({ queryKey: ["watchlist"], queryFn: api.watchlist });
  const watched = (watchlistQuery.data?.data ?? []).some((event) => event.id === eventId);

  const toggleWatch = useMutation({
    mutationFn: async () => (watched ? api.removeWatchlist(eventId) : api.addWatchlist(eventId)),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["watchlist"] })
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [onClose]);

  const event = eventQuery.data?.data;
  const chartData = (historyQuery.data?.data ?? []).map((point) => ({
    date: point.period,
    Actual: point.value,
    Forecast: point.forecast,
    "Reaction (pips)": point.priceReactionPips
  }));

  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Event details">
      <button aria-label="Close event details" className="absolute inset-0 bg-slate-950/50" onClick={onClose} />
      <div className="absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto bg-white p-4 shadow-2xl dark:bg-slate-900 sm:p-6">
        <button onClick={onClose} className="float-right min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-600">Close</button>
        {eventQuery.isLoading && <LoadingState label="Loading event" />}
        {eventQuery.isError && <ErrorState message={eventQuery.error.message} onRetry={() => void eventQuery.refetch()} />}
        {event && (
          <>
            <p className="text-sm font-semibold">{event.currency} · <ImpactBadge impact={event.impact} /></p>
            <h2 className="mt-2 text-xl font-bold">{event.title}</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{formatDateTime(event.scheduledAt, timeZone)}</p>
            <p className="mt-4 text-sm leading-6">{event.description}</p>
            <dl className="mt-5 grid grid-cols-3 gap-3 text-center">
              {([
                ["Actual", event.actual], ["Forecast", event.forecast], ["Previous", event.previous]
              ] as Array<[string, number | null]>).map(([label, value]) => (
                <div key={label} className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
                  <dt className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
                  <dd className="mt-1 text-lg font-bold tabular-nums">{formatValue(value, event.unit)}</dd>
                </div>
              ))}
            </dl>
            <button onClick={() => toggleWatch.mutate()} disabled={toggleWatch.isPending}
              aria-pressed={watched}
              className="mt-5 min-h-11 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50">
              {watched ? "Remove from watchlist" : "Add to watchlist"}
            </button>
            {toggleWatch.isError && (
              <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
                {toggleWatch.error.message} — <a className="underline" href="/auth">sign in</a> to save a watchlist.
              </p>
            )}
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Source: {event.sourceUrl
                ? <a className="underline" href={event.sourceUrl} target="_blank" rel="noreferrer">{event.sourceName}</a>
                : event.sourceName}
              {event.forecastSource ? ` · Forecast: ${event.forecastSource}` : " · No consensus forecast available"}
              {event.relatedPair ? ` · Related pair: ${event.relatedPair}` : ""}
            </p>
            {event.indicatorSlug && (
              <p className="mt-2 text-sm">
                <a className="font-medium text-teal-800 underline dark:text-teal-300"
                  href={`/indicators/${event.indicatorSlug}`}>What this indicator means</a>
                {" · "}
                <a className="font-medium text-teal-800 underline dark:text-teal-300"
                  href={`/events/${event.id}`}>Shareable event page</a>
              </p>
            )}

            <h3 className="mt-8 font-bold">Historical reaction</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Official historical values
              {historyQuery.data?.priceFeedConfigured
                ? `, with ${event.relatedPair} price reaction in pips from the licensed feed.`
                : ". Price-reaction data is hidden until a licensed price feed is configured."}
            </p>
            {historyQuery.isLoading && <LoadingState label="Loading history" />}
            {historyQuery.isError && (
              <ErrorState message={historyQuery.error.message} onRetry={() => void historyQuery.refetch()} />
            )}
            {chartData.length > 0 && (
              <div className="mt-3 h-72" aria-label="Historical actual versus forecast chart">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="value" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="pips" orientation="right" tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar yAxisId="value" dataKey="Actual" fill="#0f766e" />
                    <Bar yAxisId="value" dataKey="Forecast" fill="#94a3b8" />
                    <Line yAxisId="pips" type="monotone" dataKey="Reaction (pips)" stroke="#d97706" dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
