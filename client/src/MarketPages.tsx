import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type SignalDTO } from "./api";
import { AdSlot, EmptyState, ErrorState, LoadingState, ShareButtons } from "./components";
import { usePageTitle } from "./utils";

const fmt = (value: number | null, suffix = "") =>
  value === null ? "—" : `${value > 0 ? "+" : ""}${value}${suffix}`;

function BiasBadge({ bias, score }: { bias: SignalDTO["bias"]; score: number }) {
  const styles = {
    BULLISH: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    BEARISH: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
    NEUTRAL: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
  } as const;
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${styles[bias]}`}>
      {bias} · {score > 0 ? "+" : ""}{score}
    </span>
  );
}

function SignalCard({ signal }: { signal: SignalDTO }) {
  const chartData = signal.history.map((p) => ({ date: p.date.slice(5), value: p.value }));
  return (
    <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">{signal.instrument}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">{signal.label}</p>
        </div>
        <BiasBadge bias={signal.bias} score={signal.score} />
      </div>
      <p className="mt-3 break-words text-xl font-bold sm:text-2xl">
        {signal.lastValue}
        <span className="ml-2 text-sm font-medium text-slate-500 dark:text-slate-400">
          reference rate · {signal.lastDate} · 1d {fmt(signal.change1dPct, "%")} · 5d {fmt(signal.change5dPct, "%")}
        </span>
      </p>
      <div className="mt-3 h-36" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={40} />
            <YAxis domain={["auto", "auto"]} tick={{ fontSize: 11 }} width={52} />
            <Tooltip />
            <Area type="monotone" dataKey="value" stroke="#0f766e" fill="#99f6e4" fillOpacity={0.5} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
        <div><dt className="text-slate-500 dark:text-slate-400">SMA 10</dt><dd className="font-semibold">{signal.sma10 ?? "—"}</dd></div>
        <div><dt className="text-slate-500 dark:text-slate-400">SMA 20</dt><dd className="font-semibold">{signal.sma20 ?? "—"}</dd></div>
        <div><dt className="text-slate-500 dark:text-slate-400">RSI 14</dt><dd className="font-semibold">{signal.rsi14 ?? "—"}</dd></div>
        <div><dt className="text-slate-500 dark:text-slate-400">Momentum 10</dt><dd className="font-semibold">{fmt(signal.momentum10Pct, "%")}</dd></div>
        <div><dt className="text-slate-500 dark:text-slate-400">20-session low</dt><dd className="font-semibold">{signal.support20 ?? "—"}</dd></div>
        <div><dt className="text-slate-500 dark:text-slate-400">20-session high</dt><dd className="font-semibold">{signal.resistance20 ?? "—"}</dd></div>
      </dl>
      <h3 className="mt-4 text-sm font-bold">Why the rule says this</h3>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-700 dark:text-slate-300">
        {signal.reasons.map((reason) => <li key={reason}>{reason}</li>)}
      </ul>
      <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        <strong>Invalidation / risk:</strong> {signal.invalidation}
      </p>
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
        Source: <a className="underline" href={signal.sourceUrl} target="_blank" rel="noreferrer">{signal.sourceName}</a>
      </p>
    </article>
  );
}

export function SignalsPage() {
  usePageTitle("Daily Signals — Educational Market Bias",
    "Transparent rule-based daily bias for the US dollar index and major forex pairs from ECB reference rates and the Federal Reserve H.10 index. Educational, not financial advice.");
  const query = useQuery({ queryKey: ["signals"], queryFn: api.signals, staleTime: 30 * 60_000 });
  return (
    <section aria-label="Daily signals">
      <h1 className="text-2xl font-bold">Daily Signals</h1>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-400">
        A mechanical, fully documented daily bias for the US dollar index and major pairs,
        calculated only from official daily reference rates (ECB euro reference rates and the
        Federal Reserve Board H.10 broad dollar index). Reference rates are daily fixings, not
        live tradable prices. This is educational information, <strong>not financial advice</strong>,
        and no profit is promised or implied.
      </p>
      <div className="mt-4">
        <ShareButtons title="Meridian FX Daily Signals — educational bias from official reference rates" path="/signals" />
      </div>
      <div className="mt-5 space-y-5">
        {query.isLoading && <LoadingState label="Loading daily signals" />}
        {query.isError && <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />}
        {query.data && query.data.data.length === 0 && (
          <EmptyState message="Signals are unavailable right now because the official reference-rate sources could not be reached. We never invent values — please check back later." />
        )}
        <div className="grid gap-5 md:grid-cols-2">
          {(query.data?.data ?? []).map((signal, index) => (
            <div key={signal.instrument} className="contents">
              <SignalCard signal={signal} />
              {index === 1 && <AdSlot position="infeed" className="lg:col-span-2" />}
            </div>
          ))}
        </div>
        {query.data && (
          <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
            <h2 className="text-lg font-bold">Methodology (exact rule)</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-slate-700 dark:text-slate-300">
              <li>Trend: last reference close vs 10-session average (±25) and vs 20-session average (±25); 10 vs 20 average (±15).</li>
              <li>Momentum: 10-session percentage change, capped at ±20 points.</li>
              <li>RSI(14): above 55 adds 10, below 45 subtracts 10; extremes above 75 / below 25 are faded by 15.</li>
              <li>Score ≥ +25 is labelled BULLISH, ≤ −25 BEARISH, otherwise NEUTRAL. Support/resistance shown are simply the lowest/highest reference closes of the last 20 sessions.</li>
              <li>Cross rates (for example GBP/USD) are Meridian FX calculations from ECB EUR-based fixings; the dollar index is the Federal Reserve Board H.10 Nominal Broad Dollar Index (January 1997 = 100), not the ICE DXY.</li>
              <li>Updated once per business day when the official fixings publish. Generated {new Date(query.data.generatedAt).toUTCString()}.</li>
            </ul>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{query.data.disclaimer}</p>
            <p className="mt-2 text-sm">
              Pair this with the <Link className="font-medium text-teal-700 underline dark:text-teal-300" to="/">economic calendar</Link> and{" "}
              <Link className="font-medium text-teal-700 underline dark:text-teal-300" to="/markets">market overview</Link> before forming any view.
            </p>
          </article>
        )}
      </div>
    </section>
  );
}

export function MarketsPage() {
  usePageTitle("Market Overview — Currency Strength & Central Bank Rates",
    "Currency strength from ECB reference rates and the central-bank policy-rate board from official sources.");
  const signals = useQuery({ queryKey: ["signals"], queryFn: api.signals, staleTime: 30 * 60_000 });
  const rates = useQuery({ queryKey: ["central-bank-rates"], queryFn: api.centralBankRates });
  const strength = signals.data?.currencyStrength ?? [];
  const maxAbs = Math.max(0.1, ...strength.map((s) => Math.abs(s.changePct ?? 0)));
  return (
    <section aria-label="Market overview" className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Market Overview</h1>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-400">
          Real daily reference data only — no invented prices. Currency strength is each
          currency&apos;s percentage change against the euro over the last 5 ECB fixings;
          policy rates come from official central-bank sources stored by our ingestion.
        </p>
      </div>

      <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <h2 className="text-lg font-bold">Currency strength (5 fixings, vs EUR)</h2>
        {signals.isLoading && <LoadingState label="Loading currency strength" />}
        {signals.isError && <ErrorState message={signals.error.message} onRetry={() => void signals.refetch()} />}
        {signals.data && strength.length === 0 && <EmptyState message="Reference rates are unavailable right now." />}
        <ul className="mt-4 space-y-2">
          {strength.map((row) => (
            <li key={row.currency} className="flex items-center gap-3 text-sm">
              <span className="w-10 shrink-0 font-bold">{row.currency}</span>
              <span className="relative h-5 min-w-0 flex-1 rounded bg-slate-100 dark:bg-slate-800">
                {row.changePct !== null && (
                  <span
                    className={`absolute top-0 h-5 rounded ${row.changePct >= 0 ? "left-1/2 bg-emerald-500" : "right-1/2 bg-red-500"}`}
                    style={{ width: `${Math.min(50, (Math.abs(row.changePct) / maxAbs) * 50)}%` }}
                  />
                )}
              </span>
              <span className="w-20 shrink-0 text-right font-semibold">{fmt(row.changePct, "%")}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          Source: European Central Bank euro reference rates (Source: ECB statistics); strength calculated by Meridian FX.
          EUR is the base currency, so it reads 0% by construction.
        </p>
      </article>

      <AdSlot position="infeed" />

      <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <h2 className="text-lg font-bold">Central bank policy rates</h2>
        {rates.isLoading && <LoadingState label="Loading policy rates" />}
        {rates.isError && <ErrorState message={rates.error.message} onRetry={() => void rates.refetch()} />}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700">
                <th className="py-2 pr-4">Currency</th><th className="py-2 pr-4">Rate</th>
                <th className="py-2 pr-4">Current</th><th className="py-2 pr-4">Previous</th>
                <th className="py-2 pr-4">Period</th><th className="py-2">Source</th>
              </tr>
            </thead>
            <tbody>
              {(rates.data?.data ?? []).map((row) => (
                <tr key={row.slug} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-4 font-bold">{row.currency}</td>
                  <td className="py-2 pr-4">
                    <Link className="underline-offset-2 hover:underline" to={`/indicators/${row.slug}`}>{row.name}</Link>
                  </td>
                  <td className="py-2 pr-4 font-semibold">{row.rate === null ? "—" : `${row.rate}%`}</td>
                  <td className="py-2 pr-4">{row.previousRate === null ? "—" : `${row.previousRate}%`}</td>
                  <td className="py-2 pr-4">{row.period ?? "—"}</td>
                  <td className="py-2 text-slate-600 dark:text-slate-400">{row.sourceName || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          “—” means the official source has not supplied a value yet; values are never invented.
          CNY policy rate is admin-entered because the available BIS series for China is the Loan Prime Rate, not the PBoC policy rate.
        </p>
      </article>

      <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <h2 className="text-lg font-bold">Order flow &amp; crypto (BTC)</h2>
        <p className="mt-2 text-sm leading-6 text-slate-700 dark:text-slate-300">
          We checked the free public APIs for BTC order-book and trade-flow data (Kraken, Binance,
          CoinGecko free, Coinbase, Bitstamp). None of their free terms allow commercial public
          display on an ad-supported site without written permission or a paid licence, so this
          section stays hidden rather than showing data we have no right to publish — the same rule
          we apply to price-reaction charts. It will appear only with a licensed feed. In the
          meantime, the <Link className="font-medium text-teal-700 underline dark:text-teal-300" to="/signals">daily signals</Link> page
          explains trend, momentum and RSI from official reference rates, and our{" "}
          <Link className="font-medium text-teal-700 underline dark:text-teal-300" to="/learn">guides</Link> explain
          what order-flow indicators measure.
        </p>
        <div className="mt-4">
          <ShareButtons title="Meridian FX Market Overview — currency strength and central bank rates" path="/markets" />
        </div>
      </article>
      <AdSlot position="native" />
    </section>
  );
}

const GUIDES: Array<{ title: string; body: string[] }> = [
  {
    title: "How to read the economic calendar",
    body: [
      "Each row is a scheduled official release. Actual is the published value, Previous is the prior period's value, and Forecast is shown only when a licensed consensus or a clearly labelled admin manual forecast exists — otherwise you see “—” rather than an invented number.",
      "Impact (high/medium/low) is an editorial guide to how much a release typically moves its currency. The surprise — Actual versus Forecast — usually matters more than the headline number itself, and revisions to Previous can move markets too.",
      "Times are stored in UTC and displayed in the timezone you select, with London and New York session windows adjusted for daylight saving time."
    ]
  },
  {
    title: "What moving averages, RSI and momentum actually measure",
    body: [
      "A 10- or 20-session moving average smooths daily reference closes so trend direction is easier to see. Price above both averages suggests an uptrend in the reference series; below both suggests a downtrend.",
      "RSI(14) compares average gains to average losses over 14 sessions on a 0–100 scale. Readings above 70 are conventionally called overbought and below 30 oversold, but strong trends can stay extreme for a long time — RSI is context, not a reversal guarantee.",
      "Momentum here is simply the percentage change over 10 sessions. Our daily bias combines these three mechanical inputs with published weights; it is an educational summary of recent reference-rate behaviour, not a prediction."
    ]
  },
  {
    title: "Central bank rates and why currencies react",
    body: [
      "Policy rates set the return on holding a currency. When a central bank raises rates (or signals it will), its currency often strengthens because deposits and bonds in that currency yield more; cuts usually do the opposite. Expectations matter: a hike that was fully priced in may move nothing.",
      "Our policy-rate board uses official sources (Federal Reserve, ECB, Bank of England, Bank of Canada and BIS compilations of national central-bank rates). BIS data can lag national announcements by a few days, which we state openly."
    ]
  },
  {
    title: "What order-flow indicators measure (and why ours is hidden)",
    body: [
      "Order-flow tools look at the live order book and executed trades: bid/ask imbalance compares resting buy and sell volume, depth shows how much size sits at each price, and taker buy/sell volume shows whether aggressive traders are lifting offers or hitting bids.",
      "These need a real-time licensed market-data feed. Free exchange APIs generally forbid commercial public display without permission, so Meridian FX does not republish them. Any site showing you “order flow” without naming its data licence is worth questioning."
    ]
  },
  {
    title: "Market structure (ICT/SMC basics): BOS, CHoCH and fake breaks",
    body: [
      "Market structure is simply the overall direction price is travelling in. Higher highs with higher lows describe a bullish structure; lower highs with lower lows describe a bearish one. When price breaks the previous swing high and closes above it, traders call that a Break of Structure (BOS) to the upside; a close below the previous swing low is a BOS to the downside. Structure comes first — any trade idea built against it is fighting the prevailing direction.",
      "Not every break is real. Before trusting one, check three things: did the candle body close beyond the level, or did only a wick poke through? After the break, does price retest and respect the old level, or does it fall straight back inside? And was a high-impact news release printing at the time? News spikes routinely distort structure for a few minutes, which is why checking the economic calendar first is part of the method, not an optional extra.",
      "A Change of Character (CHoCH) is the first warning that direction may be turning: in a bullish structure, price breaks the previous higher low for the first time (or the previous lower high in a bearish structure). A CHoCH is not proof the trend has ended — it is a signal to stop assuming continuation and start looking for confirmation from the other side.",
      "Structure analysis works best alongside the calendar. Before a session, note which currencies have high-impact releases, read Previous and (where available) Forecast, and after the release compare Actual with expectations — that surprise gap is often what drives the sharp move that breaks or confirms structure.",
      "Common mistakes: calling every small break a BOS (keep swing points clear and consistent), planning structure trades into scheduled news, and having no invalidation — decide in advance which level, if broken, proves your reading wrong. This guide is educational only, not financial advice, and no structure method guarantees profit."
    ]
  },
  {
    title: "Liquidity and order blocks (ICT/SMC basics)",
    body: [
      "Liquidity is where orders are likely to be waiting. Obvious swing highs and lows, and especially equal highs or equal lows where price has turned twice at nearly the same level, tend to attract stop-loss orders just beyond them. ICT/SMC traders call those areas liquidity pools: price often moves toward them not by accident, but because that is where resting orders can be matched.",
      "A liquidity sweep (sometimes called a stop hunt) is a quick push beyond such a level that does not hold: price pokes above equal highs, triggers stops, then closes back below and reverses. Contrast that with a genuine break of structure, where the candle body closes beyond the level and price holds there on a retest. The wick-versus-body close test from our market-structure guide is exactly how you tell the two apart in real time.",
      "An order block is the last opposite-direction candle (or small cluster) before a strong impulsive move that breaks structure — for example, the final down candle before price rallies hard through a previous swing high. The idea is that large orders were placed there, so if price later returns to that zone, traders watch whether it reacts again. The zone is the whole candle range, not a single price line, and it matters most when the move away from it was fast and decisive (displacement), not a slow drift.",
      "Not every order block works, and most fail in a strong trend or into scheduled news. Before trusting one, ask: did the move away actually break structure? Is the block aligned with the higher-timeframe direction? And is a high-impact release due on this currency — check the calendar, because news spikes sweep liquidity and slice through order blocks routinely. Decide your invalidation in advance: a body close through the far side of the block means the idea was wrong.",
      "Common mistakes: marking every candle as an order block (no displacement, no block), trading a block against the prevailing structure, and treating a sweep as a guaranteed reversal instead of one clue among several. Liquidity and order blocks are a way of reading where orders may sit — they are not proof of what price will do next. Educational only, not financial advice, and no method guarantees profit."
    ]
  },
  {
    title: "Order flow in plain words: footprint, bid x ask, DOM and volume profile",
    body: [
      "Price action shows you where price went; order flow tries to show you why. Instead of only looking at a candle's open, high, low and close, order-flow tools break the candle down into the actual trades inside it — how much volume traded at each price, and whether buyers or sellers were the aggressive side pushing it. Think of a normal candle as the final score and order flow as watching the match.",
      "A footprint chart prints that breakdown inside each candle: at every price level you see two numbers, bid x ask. The bid side is volume traded when sellers hit resting buy orders; the ask side is volume traded when buyers lifted resting sell orders. When the ask number is much larger than the bid at a level, aggressive buyers were in control there — and the reverse for sellers. A big imbalance that price then moves away from can mark where one side got trapped, but an imbalance alone is not a trade signal.",
      "The DOM (depth of market) is the live order book: resting buy orders stacked below price and resting sell orders stacked above it. Large resting size can act like a wall that slows price, but orders can be pulled in a split second, so DOM size is intention, not a promise. Volume profile answers a different question — where did most trading happen? The POC (point of control) is the single price with the most volume, the value area is the range where roughly 70% of volume traded, and its edges are the VAH (value area high) and VAL (value area low). Price accepted inside value tends to rotate; price accepted outside it suggests the market is repricing.",
      "A simple way to combine them with the calendar: first check structure (our BOS/CHoCH guide) to know the direction, then use the volume profile to see whether price is inside value or stretching away from it, then let footprint imbalances confirm whether aggressive flow agrees with your idea at your level. And always check the economic calendar first — a high-impact release can flip aggressive flow in seconds, so order-flow readings taken into scheduled news are the least reliable of all.",
      "Common mistakes: treating every imbalance as a guaranteed reversal, reading DOM walls as solid support or resistance, and using order flow without a higher-timeframe level or invalidation. Order flow is a confirmation tool, not a crystal ball. Educational only, not financial advice, and no method guarantees profit."
    ]
  },
  {
    title: "Risk basics every beginner should know",
    body: [
      "Leverage magnifies losses as well as gains, and most retail forex accounts lose money. Never trade money you cannot afford to lose, and treat any signal — including ours — as one input among many, never as an instruction.",
      "Reference rates on this site are daily official fixings for information only. They are not tradable prices, spreads or execution quotes."
    ]
  }
];

export function LearnPage() {
  usePageTitle("Learn — Forex Guides & FAQ",
    "Original Meridian FX guides: reading the economic calendar, moving averages, RSI, central bank rates, order flow, ICT/SMC market structure, liquidity and order blocks, order flow in plain words (footprint, bid x ask, DOM, volume profile), and risk basics.");
  return (
    <section aria-label="Learn" className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Learn</h1>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-400">
          Original, plain-English guides written by Meridian FX. Educational only — not financial advice.
        </p>
      </div>
      {GUIDES.map((guide, index) => (
        <div key={guide.title} className="contents">
          <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
            <h2 className="text-lg font-bold">{guide.title}</h2>
            {guide.body.map((paragraph) => (
              <p key={paragraph.slice(0, 40)} className="mt-2 text-sm leading-6 text-slate-700 dark:text-slate-300">{paragraph}</p>
            ))}
          </article>
          {index === 1 && <AdSlot position="infeed" />}
        </div>
      ))}
      <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <h2 className="text-lg font-bold">Frequently asked questions</h2>
        <dl className="mt-3 space-y-4 text-sm leading-6">
          <div>
            <dt className="font-bold">Where does your data come from?</dt>
            <dd className="text-slate-700 dark:text-slate-300">Free official sources only: BLS, BEA (with its free key), Eurostat, ECB, Bank of England, Bank of Canada, BIS, and Federal Reserve/ECB press releases. Every event and rate names its source.</dd>
          </div>
          <div>
            <dt className="font-bold">Why does Forecast show “—”?</dt>
            <dd className="text-slate-700 dark:text-slate-300">Consensus forecasts are licensed commercial data. Without a licensed provider we show “—” or a clearly labelled “Manual forecast (admin)” instead of inventing a number.</dd>
          </div>
          <div>
            <dt className="font-bold">Are the daily signals trading advice?</dt>
            <dd className="text-slate-700 dark:text-slate-300">No. They are a transparent mechanical summary of recent official reference rates with the exact rule published on the signals page. They promise no profit and must not be treated as a recommendation.</dd>
          </div>
          <div>
            <dt className="font-bold">Why is there no BTC or order-flow section yet?</dt>
            <dd className="text-slate-700 dark:text-slate-300">No free source we checked allows commercial public display of BTC order-book/trade data without permission or a paid licence. We would rather hide the section than publish data unlawfully.</dd>
          </div>
        </dl>
        <p className="mt-4 text-sm">
          Start with the <Link className="font-medium text-teal-700 underline dark:text-teal-300" to="/">calendar</Link>, then{" "}
          <Link className="font-medium text-teal-700 underline dark:text-teal-300" to="/signals">daily signals</Link> and{" "}
          <Link className="font-medium text-teal-700 underline dark:text-teal-300" to="/markets">market overview</Link>.
        </p>
        <div className="mt-4">
          <ShareButtons title="Meridian FX Learn — original forex guides" path="/learn" />
        </div>
      </article>
      <AdSlot position="native" />
    </section>
  );
}
