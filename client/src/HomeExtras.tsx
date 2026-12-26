import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";
import { CURRENCIES, formatValue } from "@meridian/shared";
import { api } from "./api";
import { EmptyState, LoadingState } from "./components";

/** Currency centres shown on the globe: the nine launch currencies. */
const HUBS = [
  { code: "USD", city: "Washington", lat: 38.9, lon: -77.0 },
  { code: "EUR", city: "Frankfurt", lat: 50.1, lon: 8.7 },
  { code: "GBP", city: "London", lat: 51.5, lon: -0.12 },
  { code: "JPY", city: "Tokyo", lat: 35.7, lon: 139.7 },
  { code: "AUD", city: "Sydney", lat: -33.9, lon: 151.2 },
  { code: "NZD", city: "Wellington", lat: -41.3, lon: 174.8 },
  { code: "CAD", city: "Ottawa", lat: 45.4, lon: -75.7 },
  { code: "CHF", city: "Zurich", lat: 47.4, lon: 8.5 },
  { code: "CNY", city: "Beijing", lat: 39.9, lon: 116.4 }
] as const;

/**
 * Rotating canvas globe marking the nine currency centres.
 * Purely decorative geography — it shows no market data.
 * Honours prefers-reduced-motion by rendering a single static frame.
 */
export function Globe({ size = 190 }: { size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rotation = 0.6;
    let frame = 0;

    const draw = () => {
      const { width, height } = canvas;
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width, height) / 2 - 6;
      ctx.clearRect(0, 0, width, height);
      const gradient = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.4, 10, cx, cy, radius);
      gradient.addColorStop(0, "rgba(125,211,252,0.95)");
      gradient.addColorStop(0.6, "rgba(14,116,144,0.92)");
      gradient.addColorStop(1, "rgba(8,47,73,0.96)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 1;
      for (let i = -2; i <= 2; i += 1) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(1, radius * Math.abs(Math.cos(i * 0.55 + rotation * 0.4)) * 0.98),
          radius, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const f of [-0.6, -0.3, 0, 0.3, 0.6]) {
        const y = cy + f * radius;
        const r = radius * Math.sqrt(1 - f * f);
        ctx.beginPath();
        ctx.ellipse(cx, y, r, r * 0.22, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      for (const hub of HUBS) {
        const lat = (hub.lat * Math.PI) / 180;
        const lon = ((hub.lon + rotation * 57.3) * Math.PI) / 180;
        const x = cx + radius * Math.cos(lat) * Math.sin(lon);
        const y = cy - radius * Math.sin(lat);
        const facing = Math.cos(lat) * Math.cos(lon);
        if (facing <= 0.05) continue;
        ctx.fillStyle = "#fbbf24";
        ctx.beginPath();
        ctx.arc(x, y, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 9px sans-serif";
        ctx.fillText(hub.code, x + 5, y + 3);
      }
      rotation += 0.006;
      if (!reduced) frame = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      role="img"
      aria-label={`Globe marking the currency centres: ${HUBS.map((h) => `${h.code} ${h.city}`).join(", ")}`}
      className="h-auto w-[150px] shrink-0 rounded-full bg-white/10 sm:w-[190px]"
    />
  );
}

export function Hero() {
  return (
    <section aria-label="About Meridian FX"
      className="flex flex-col items-center gap-5 rounded-3xl bg-gradient-to-br from-teal-950 via-teal-800 to-cyan-900 p-5 text-center text-white shadow-lg sm:p-8 md:flex-row md:text-left">
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Meridian FX</h1>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-teal-50/95 md:mx-0">
          Forex economic calendar and market news from official sources — BLS, Eurostat,
          the ECB and central-bank releases. Real values only: forecast shows "—" until a
          licensed consensus or a clearly labelled admin entry exists.
        </p>
        <p className="mt-3 text-xs text-teal-100/85">
          {HUBS.map((h) => `${h.code} ${h.city}`).join(" · ")}
        </p>
      </div>
      <Globe />
    </section>
  );
}

export function StatsBar() {
  const events = useQuery({
    queryKey: ["stats", "events"],
    queryFn: () => api.events(new URLSearchParams({ page: "1", pageSize: "1" }))
  });
  const indicators = useQuery({ queryKey: ["indicators"], queryFn: api.indicators });
  const news = useQuery({ queryKey: ["stats", "news"], queryFn: () => api.news(1, 1) });

  const stats: Array<[string, string]> = [
    [events.data ? String(events.data.pagination.total) : "—", "Calendar events"],
    [indicators.data ? String(indicators.data.data.length) : "—", "Indicators"],
    [String(CURRENCIES.length), "Currencies"],
    [news.data ? String(news.data.pagination.total) : "—", "News items"],
    ["0", "Invented values"]
  ];
  return (
    <section aria-label="Coverage" className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {stats.map(([value, label], index) => (
        <div key={label}
          className={`${index === stats.length - 1 ? "col-span-2 sm:col-span-1 " : ""}rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-4`}>
          <p className="text-xl font-bold tabular-nums sm:text-2xl">{value}</p>
          <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}
          </p>
        </div>
      ))}
    </section>
  );
}

function sessionState(timeZone: string, now: Date): { open: boolean; localTime: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", hour12: false, weekday: "short"
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = Number(get("hour")) % 24;
  const weekday = get("weekday");
  const isWeekday = !["Sat", "Sun"].includes(weekday);
  return { open: isWeekday && hour >= 8 && hour < 17, localTime: `${get("hour")}:${get("minute")}` };
}

export function SessionCards() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const sessions = [
    { name: "London session", zone: "Europe/London", classes: "from-blue-950 to-blue-700" },
    { name: "New York session", zone: "America/New_York", classes: "from-orange-950 to-orange-700" }
  ];
  return (
    <section aria-label="Market sessions" className="mt-5 grid gap-3 sm:grid-cols-2">
      {sessions.map((session) => {
        const state = sessionState(session.zone, now);
        return (
          <div key={session.zone}
            className={`rounded-2xl bg-gradient-to-br ${session.classes} p-4 text-white shadow-sm`}>
            <p className="flex items-center justify-between font-bold">
              {session.name}
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                state.open ? "bg-emerald-400 text-emerald-950" : "bg-white/20 text-white"}`}>
                {state.open ? "Open" : "Closed"}
              </span>
            </p>
            <p className="mt-1 text-sm text-white/90">
              08:00–17:00 {session.zone} · local time {state.localTime} · DST-safe
            </p>
          </div>
        );
      })}
    </section>
  );
}

const CHARTS = [
  { slug: "us-cpi-mm", color: "#0d9488", kind: "area" },
  { slug: "us-nonfarm-payrolls", color: "#2563eb", kind: "bar" },
  { slug: "us-unemployment-rate", color: "#9333ea", kind: "area" },
  { slug: "eu-deposit-facility-rate", color: "#ea580c", kind: "area" },
  { slug: "eu-unemployment-rate", color: "#0891b2", kind: "area" },
  { slug: "eu-gdp-qq", color: "#16a34a", kind: "bar" }
] as const;

function IndicatorChart({ slug, color, kind }: { slug: string; color: string; kind: "area" | "bar" }) {
  const query = useQuery({
    queryKey: ["indicator-history", slug],
    queryFn: () => api.indicatorHistory(slug)
  });
  const points = (query.data?.data ?? []).slice(-18);
  const latest = points[points.length - 1];
  const meta = query.data?.indicator;

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <header className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-semibold">
          {meta ? `${meta.currency} ${meta.name}` : slug}
        </h3>
        <p className="text-lg font-bold tabular-nums">
          {latest && meta ? formatValue(latest.value, meta.unit) : "—"}
        </p>
      </header>
      {query.isLoading && <LoadingState label="Loading chart" />}
      {query.isError && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{query.error.message}</p>
      )}
      {query.data && points.length === 0 && (
        <EmptyState message="No official observations stored yet for this indicator." />
      )}
      {points.length > 0 && (
        <>
          <div className="mt-2 h-36" aria-label={`${meta?.name ?? slug} history chart`}>
            <ResponsiveContainer width="100%" height="100%">
              {kind === "bar" ? (
                <BarChart data={points}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 10 }} width={36} />
                  <Tooltip />
                  <Bar dataKey="value" name={meta?.name ?? "Value"} radius={[3, 3, 0, 0]}>
                    {points.map((point) => (
                      <Cell key={point.period} fill={point.value < 0 ? "#dc2626" : color} />
                    ))}
                  </Bar>
                </BarChart>
              ) : (
                <AreaChart data={points}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 10 }} width={36} domain={["auto", "auto"]} />
                  <Tooltip />
                  <Area type="monotone" dataKey="value" name={meta?.name ?? "Value"}
                    stroke={color} strokeWidth={2.5} fill={color} fillOpacity={0.16} />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {points[0].period} → {latest?.period} · Source: {meta?.sourceName}
            {meta && (
              <> · <a className="font-medium text-teal-800 underline dark:text-teal-300"
                href={`/indicators/${meta.slug}`}>What this means</a></>
            )}
          </p>
        </>
      )}
    </article>
  );
}

export function IndicatorCharts() {
  return (
    <section aria-label="Indicator charts" className="mt-8">
      <h2 className="text-xl font-bold">Indicator charts</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Latest official observations stored by ingestion. An empty chart means the source
        has not supplied data yet — values are never invented.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {CHARTS.map((chart) => (
          <IndicatorChart key={chart.slug} slug={chart.slug} color={chart.color} kind={chart.kind} />
        ))}
      </div>
    </section>
  );
}

/** Daily educational bias strip (ECB reference rates + Fed H.10). */
export function SignalsTeaser() {
  const query = useQuery({ queryKey: ["signals"], queryFn: api.signals, staleTime: 30 * 60_000 });
  const top = (query.data?.data ?? []).slice(0, 5);
  return (
    <section aria-label="Daily signals" className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">Daily signals — educational bias</h2>
        <Link className="text-sm font-medium text-teal-700 underline dark:text-teal-300" to="/signals">
          Full signals &amp; methodology
        </Link>
      </div>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Rule-based trend/momentum/RSI bias from official daily reference rates. Not financial advice.
      </p>
      {top.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
          {query.isLoading ? "Loading…" : "Signals unavailable right now — values are never invented."}
        </p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-2">
          {top.map((signal) => (
            <li key={signal.instrument}
              className={`rounded-full px-3 py-2 text-sm font-semibold ${
                signal.bias === "BULLISH"
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                  : signal.bias === "BEARISH"
                    ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"
                    : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"}`}>
              {signal.instrument} {signal.bias} {signal.score > 0 ? "+" : ""}{signal.score}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
