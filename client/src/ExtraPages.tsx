import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { formatValue } from "@meridian/shared";
import { api } from "./api";
import { EmptyState, ErrorState, ImpactBadge, LoadingState, ShareButtons } from "./components";
import { formatDateTime, usePageTitle } from "./utils";


export function IndicatorsPage() {
  usePageTitle("Economic Indicators", "What each forex economic indicator means and why traders watch it.");
  const query = useQuery({ queryKey: ["indicators"], queryFn: api.indicators });
  return (
    <section aria-label="Economic indicators">
      <h1 className="text-2xl font-bold">Economic Indicators</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Original explanations of every release on the calendar, with its official source.
      </p>
      <div className="mt-5">
        {query.isLoading && <LoadingState label="Loading indicators" />}
        {query.isError && <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />}
        <ul className="grid gap-4 sm:grid-cols-2">
          {(query.data?.data ?? []).map((indicator) => (
            <li key={indicator.slug} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
              <p className="text-sm font-semibold">{indicator.currency} · <ImpactBadge impact={indicator.impact} /></p>
              <h2 className="mt-1 font-bold">
                <Link className="underline-offset-2 hover:underline" to={`/indicators/${indicator.slug}`}>
                  {indicator.name}
                </Link>
              </h2>
              <p className="mt-2 line-clamp-3 text-sm text-slate-700 dark:text-slate-300">{indicator.description}</p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Source: {indicator.sourceName}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function IndicatorPage() {
  const { slug = "" } = useParams();
  const query = useQuery({ queryKey: ["indicator", slug], queryFn: () => api.indicator(slug) });
  usePageTitle(query.data?.data.name ?? "Indicator", query.data?.data.description);
  if (query.isLoading) return <LoadingState label="Loading indicator" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const indicator = query.data?.data;
  if (!indicator) return <EmptyState message="Indicator not found." />;
  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
      <p className="text-sm font-semibold">{indicator.currency} · <ImpactBadge impact={indicator.impact} />
        {" "}· {indicator.frequency}{indicator.relatedPair ? ` · ${indicator.relatedPair}` : ""}</p>
      <h1 className="mt-2 text-2xl font-bold">{indicator.name}</h1>
      <h2 className="mt-6 font-bold">What it measures</h2>
      <p className="mt-2 text-sm leading-7">{indicator.description}</p>
      <h2 className="mt-6 font-bold">Why traders watch it</h2>
      <p className="mt-2 text-sm leading-7">{indicator.whyItMatters}</p>
      <p className="mt-6 text-sm">
        Official source:{" "}
        <a className="underline" href={indicator.sourceUrl} target="_blank" rel="noreferrer">
          {indicator.sourceName}
        </a>
      </p>
      <p className="mt-4 text-sm">
        <Link className="font-medium text-teal-800 underline dark:text-teal-300"
          to={`/?currency=${indicator.currency}&search=${encodeURIComponent(indicator.name.split(" ").slice(0, 2).join(" "))}`}>
          See upcoming releases on the calendar
        </Link>
      </p>
    </article>
  );
}

export function EventPage() {
  const { id = "" } = useParams();
  const query = useQuery({ queryKey: ["event", id], queryFn: () => api.event(id) });
  usePageTitle(query.data?.data.title ?? "Event", query.data?.data.description);
  if (query.isLoading) return <LoadingState label="Loading event" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const event = query.data?.data;
  if (!event) return <EmptyState message="Event not found." />;
  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
      <p className="text-sm font-semibold">{event.currency} · <ImpactBadge impact={event.impact} /></p>
      <h1 className="mt-2 text-2xl font-bold">{event.title}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{formatDateTime(event.scheduledAt, "UTC-5")}</p>
      <p className="mt-4 text-sm leading-7">{event.description}</p>
      <dl className="mt-5 grid grid-cols-3 gap-3 text-center">
        {([["Actual", event.actual], ["Forecast", event.forecast], ["Previous", event.previous]] as const)
          .map(([label, value]) => (
            <div key={label} className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
              <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
              <dd className="mt-1 text-lg font-bold">{formatValue(value, event.unit)}</dd>
            </div>
          ))}
      </dl>
      <p className="mt-4 text-sm">
        Source: {event.sourceUrl
          ? <a className="underline" href={event.sourceUrl} target="_blank" rel="noreferrer">{event.sourceName}</a>
          : event.sourceName}
        {event.forecastSource ? ` · Forecast: ${event.forecastSource}` : " · No consensus forecast available"}
      </p>
      <div className="mt-5">
        <ShareButtons title={`${event.currency} ${event.title} — Meridian FX`} path={`/events/${event.id}`} />
      </div>
    </article>
  );
}

export { AdminPage } from "./AdminPage";
