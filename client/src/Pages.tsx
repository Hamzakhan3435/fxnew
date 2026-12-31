import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CURRENCIES, IMPACTS, cloudinaryOptimized, formatValue, type CurrencyCode, type Impact } from "@meridian/shared";
import { api } from "./api";
import { AdSlot, EmptyState, ErrorState, ImpactBadge, LoadingState, ShareButtons } from "./components";
import { formatDateTime, usePageTitle } from "./utils";

export function NewsPage() {
  usePageTitle("Market News", "Latest forex and macro market news with sources and timestamps.");
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ["news", page], queryFn: () => api.news(page, 12) });
  return (
    <section aria-label="Market news">
      <h1 className="text-2xl font-bold">Market News</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Original Meridian FX articles and official central-bank releases, always with source and link.
        Subscribe via <a className="underline" href="/feed.xml">RSS</a>.
      </p>
      <div className="mt-4">
        <ShareButtons title="Meridian FX Market News" path="/news" />
      </div>
      <div className="mt-5">
        {query.isLoading && <LoadingState label="Loading news" />}
        {query.isError && <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />}
        {query.data && query.data.data.length === 0 && <EmptyState message="No news items yet." />}
        <ul className="space-y-4">
          {(query.data?.data ?? []).map((item, index) => (
            <li key={item.id}>
              <article className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
                <div className="flex flex-wrap gap-2">
                  {item.currencies.map((currency) => (
                    <span key={currency} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold dark:bg-slate-800">{currency}</span>
                  ))}
                </div>
                {item.imageUrl && (
                  <img src={cloudinaryOptimized(item.imageUrl, 1200) ?? item.imageUrl} alt=""
                    loading="lazy" className="mt-3 max-h-72 w-full rounded-lg object-cover" />
                )}
                <h2 className="mt-2 text-lg font-bold">
                  {item.sourceUrl ? <a className="underline-offset-2 hover:underline" href={item.sourceUrl} target="_blank" rel="noreferrer">{item.title}</a> : item.title}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-700 dark:text-slate-300">{item.summary}</p>
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  {item.sourceName} · {formatDateTime(item.publishedAt, "UTC-5")}
                </p>
              </article>
              {index === 3 && <AdSlot position="infeed" className="mt-4" />}
            </li>
          ))}
        </ul>
        <AdSlot position="native" className="mt-4" />
        {query.data && query.data.pagination.total > query.data.pagination.pageSize && (
          <nav aria-label="News pages" className="mt-5 flex gap-3 text-sm">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}
              className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 disabled:opacity-40 dark:border-slate-600">Previous</button>
            <span className="py-1">Page {page}</span>
            <button disabled={page * query.data.pagination.pageSize >= query.data.pagination.total}
              onClick={() => setPage((p) => p + 1)}
              className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 disabled:opacity-40 dark:border-slate-600">Next</button>
          </nav>
        )}
      </div>
    </section>
  );
}

export function WatchlistPage() {
  usePageTitle("Watchlist & Alerts", "Your watched economic events and browser alert preferences.");
  const queryClient = useQueryClient();
  const watchlist = useQuery({ queryKey: ["watchlist"], queryFn: api.watchlist });
  const remove = useMutation({
    mutationFn: (eventId: string) => api.removeWatchlist(eventId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["watchlist"] })
  });
  return (
    <section aria-label="Watchlist">
      <h1 className="text-2xl font-bold">Watchlist</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Saved to your account. <Link className="underline" to="/auth">Sign in</Link> to view and manage it.
      </p>
      <div className="mt-5">
        {watchlist.isLoading && <LoadingState label="Loading watchlist" />}
        {watchlist.isError && <ErrorState message={watchlist.error.message} onRetry={() => void watchlist.refetch()} />}
        {watchlist.data && watchlist.data.data.length === 0 && (
          <EmptyState message="Nothing watched yet. Open an event on the calendar and add it to your watchlist." />
        )}
        <ul className="space-y-3">
          {(watchlist.data?.data ?? []).map((event) => (
            <li key={event.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <span className="font-bold">{event.currency}</span>
              <ImpactBadge impact={event.impact} />
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-medium">{event.title}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{formatDateTime(event.scheduledAt, "UTC-5")}</p>
              </div>
              <span className="text-sm tabular-nums">
                A {formatValue(event.actual, event.unit)} · F {formatValue(event.forecast, event.unit)} · P {formatValue(event.previous, event.unit)}
              </span>
              <button onClick={() => remove.mutate(event.id)}
                className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">
                Remove
              </button>
            </li>
          ))}
        </ul>
      </div>
      <AlertsPanel />
    </section>
  );
}

function AlertsPanel() {
  const queryClient = useQueryClient();
  const alerts = useQuery({ queryKey: ["alerts"], queryFn: api.alerts });
  const [enabled, setEnabled] = useState(false);
  const [minutesBefore, setMinutesBefore] = useState(15);
  const [impacts, setImpacts] = useState<Impact[]>(["HIGH"]);
  const [currencies, setCurrencies] = useState<CurrencyCode[]>([]);
  const [permission, setPermission] = useState<string>(
    "Notification" in window ? Notification.permission : "unsupported"
  );
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (alerts.data) {
      setEnabled(alerts.data.data.enabled);
      setMinutesBefore(alerts.data.data.minutesBefore);
      setImpacts(alerts.data.data.impacts);
      setCurrencies(alerts.data.data.currencies);
    }
  }, [alerts.data]);

  const save = useMutation({
    mutationFn: () => api.saveAlerts({ enabled, minutesBefore, impacts, currencies }),
    onSuccess: () => {
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["alerts"] });
    }
  });

  const requestPermission = async () => {
    if (!("Notification" in window)) return;
    setPermission(await Notification.requestPermission());
  };

  const toggle = <T,>(values: T[], value: T): T[] =>
    values.includes(value) ? values.filter((v) => v !== value) : [...values, value];

  return (
    <section aria-label="Alert preferences" className="mt-8 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
      <h2 className="text-lg font-bold">Browser alerts</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Notifications fire only while this app is open, and only after you grant browser permission.
        Current permission: <strong>{permission}</strong>.
      </p>
      {alerts.isLoading && <LoadingState label="Loading alert preferences" />}
      {alerts.isError && <ErrorState message={alerts.error.message} onRetry={() => void alerts.refetch()} />}
      <div className="mt-4 space-y-4">
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Enable alerts for watched events
        </label>
        <label className="block text-sm font-medium">Minutes before release
          <input type="number" min={1} max={1440} value={minutesBefore}
            onChange={(e) => setMinutesBefore(Number(e.target.value))}
            className="ml-2 min-h-11 w-24 rounded-lg border border-slate-300 px-2 py-2 dark:border-slate-600 dark:bg-slate-800" />
        </label>
        <fieldset>
          <legend className="text-sm font-semibold">Impact levels</legend>
          <div className="mt-2 flex gap-3">
            {IMPACTS.map((impact) => (
              <label key={impact} className="flex min-h-11 items-center gap-1 text-sm">
                <input type="checkbox" checked={impacts.includes(impact)}
                  onChange={() => setImpacts((values) => toggle(values, impact))} />
                {impact.charAt(0) + impact.slice(1).toLowerCase()}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-semibold">Currencies (empty = all)</legend>
          <div className="mt-2 flex flex-wrap gap-3">
            {CURRENCIES.map((currency) => (
              <label key={currency} className="flex min-h-11 items-center gap-1 text-sm">
                <input type="checkbox" checked={currencies.includes(currency)}
                  onChange={() => setCurrencies((values) => toggle(values, currency))} />
                {currency}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void requestPermission()}
            className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">
            Allow browser notifications
          </button>
          <button onClick={() => save.mutate()} disabled={save.isPending}
            className="min-h-11 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50">
            Save alert preferences
          </button>
          {saved && <span role="status" className="py-2 text-sm text-emerald-700 dark:text-emerald-300">Saved.</span>}
          {save.isError && <span role="alert" className="py-2 text-sm text-red-700 dark:text-red-300">{save.error.message}</span>}
        </div>
      </div>
    </section>
  );
}

function StaticPage({ title, children }: { title: string; children: React.ReactNode }) {
  usePageTitle(title);
  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
      <h1 className="text-2xl font-bold">{title}</h1>
      <div className="mt-4 space-y-4 text-sm leading-7 text-slate-700 dark:text-slate-300">{children}</div>
    </article>
  );
}

export function AboutPage() {
  return (
    <StaticPage title="About Meridian FX">
      <p>Meridian FX is an independent economic calendar and market-news tool for forex traders. It tracks scheduled releases and central-bank decisions across nine major currencies (USD, EUR, GBP, JPY, AUD, NZD, CAD, CHF and CNY), compares actual values with previous values, and publishes transparent, rule-based daily signals derived from official reference rates.</p>
      <p>Calendar values come from official public sources (such as the BLS, Federal Reserve, Eurostat, the ECB, the Bank of England, the Bank of Canada and the BIS) or are entered by our editors with the source shown. Where no licensed consensus forecast is available, Forecast shows "—" rather than an invented number.</p>
    </StaticPage>
  );
}

export function PrivacyPage() {
  return (
    <StaticPage title="Privacy Policy">
      <p>Accounts are provided by Supabase Auth. We store your email, watchlist and alert preferences so the service works across devices, and we do not sell personal information. Images are stored and delivered by Cloudinary.</p>
      <p>With your consent, cookies may be used for analytics and advertising. Advertising on this site is provided by Adsterra (and may in future include Google AdSense); these partners may use cookies and similar technologies to serve and measure ads, subject to their own privacy policies. No advertising script loads before you give cookie consent. Visitors in some regions need a certified consent management platform before personalised advertising can run; the site operator must enable one where required.</p>
      <p>You can withdraw cookie consent at any time by clearing this site's browser storage. Contact us via the <Link className="underline" to="/contact">Contact page</Link> with privacy questions.</p>
    </StaticPage>
  );
}

export function TermsPage() {
  return (
    <StaticPage title="Terms of Use">
      <p>By using Meridian FX you agree that calendar and news content is provided for general information only, without warranties of accuracy, completeness, or timeliness.</p>
      <p>You must not scrape, resell, or redistribute data from this site except as permitted by law or the original source's licence. Official-source data remains subject to each source's reuse terms, which we attribute on every event.</p>
    </StaticPage>
  );
}

export function ContactPage() {
  return (
    <StaticPage title="Contact">
      <p>Questions, corrections, or data-licensing enquiries are welcome. Email us at <a className="break-all font-medium text-teal-700 underline dark:text-teal-300" href="mailto:jangdara2000@gmail.com">jangdara2000@gmail.com</a>.</p>
      <p>We aim to respond within two business days.</p>
    </StaticPage>
  );
}

export function DisclaimerPage() {
  return (
    <StaticPage title="Financial Risk Disclaimer">
      <p>Trading foreign exchange on margin carries a high level of risk and may not be suitable for all investors. The high degree of leverage can work against you as well as for you. Before deciding to trade, carefully consider your investment objectives, level of experience, and risk appetite. You could lose some or all of your initial investment.</p>
      <p>Nothing on this site is financial advice, a recommendation, or a solicitation to buy or sell any currency or instrument. Past price reactions do not predict future results.</p>
    </StaticPage>
  );
}

export function NotFoundPage() {
  usePageTitle("Page not found");
  return (
    <section className="py-16 text-center">
      <h1 className="text-3xl font-bold">Page not found</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-400">That page does not exist.</p>
      <Link to="/" className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800">
        Back to the calendar
      </Link>
    </section>
  );
}
