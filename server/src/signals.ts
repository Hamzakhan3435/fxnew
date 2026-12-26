import { inflateRawSync } from "node:zlib";

/**
 * Daily educational market bias ("signals") derived transparently from real,
 * licence-ok daily reference data:
 *  - ECB euro foreign exchange reference rates (ESCB reuse policy: free reuse
 *    including commercial, with source quoted; derived values labelled as our
 *    calculation). https://www.ecb.europa.eu/stats/eurofxref/
 *  - Federal Reserve Board H.10 Nominal Broad Dollar Index (Board website
 *    content is public domain; cite the Board as source).
 *    https://www.federalreserve.gov/releases/h10/
 *
 * These are daily reference fixings, NOT live tradable prices. The bias is a
 * mechanical rule (trend vs moving averages + RSI + momentum + recent range),
 * shown with its inputs. It is educational information, not financial advice,
 * and carries no profit promise. No BTC/order-flow data is shown: no free
 * source was found whose terms allow commercial public display (Kraken,
 * Binance, CoinGecko free, Coinbase and Bitstamp all require permission or a
 * paid licence), so that section stays hidden until a licensed feed exists —
 * the same rule as the price-reaction chart.
 */

export interface DailyPoint { date: string; value: number }

export interface SignalResult {
  instrument: string;
  label: string;
  bias: "BULLISH" | "BEARISH" | "NEUTRAL";
  score: number; // -100..100, mechanical rule output
  lastValue: number;
  lastDate: string;
  change1dPct: number | null;
  change5dPct: number | null;
  sma10: number | null;
  sma20: number | null;
  rsi14: number | null;
  momentum10Pct: number | null;
  support20: number | null; // lowest close of last 20 sessions (reference range)
  resistance20: number | null; // highest close of last 20 sessions
  invalidation: string;
  reasons: string[];
  history: DailyPoint[]; // last 60 sessions for charting
  sourceName: string;
  sourceUrl: string;
}

const round = (v: number, dp = 4) => Math.round(v * 10 ** dp) / 10 ** dp;

export function sma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const slice = values.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / period;
}

/** Wilder RSI. Returns null when there is not enough history. */
export function rsi(values: number[], period = 14): number | null {
  if (values.length < period + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    if (diff > 0) gain += diff; else loss -= diff;
  }
  gain /= period;
  loss /= period;
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

export function pctChange(values: number[], sessionsBack: number): number | null {
  if (values.length <= sessionsBack) return null;
  const prev = values[values.length - 1 - sessionsBack];
  if (prev === 0) return null;
  return ((values[values.length - 1] - prev) / prev) * 100;
}

/**
 * Mechanical daily bias. Scoring (documented on the Signals page):
 *  trend: last close vs SMA10 (+/-25) and vs SMA20 (+/-25),
 *         SMA10 vs SMA20 (+/-15)
 *  momentum: 10-session % change, capped (+/-20)
 *  RSI14: above 55 adds, below 45 subtracts, extremes (>75/<25) fade (+/-15)
 * Score >= 25 BULLISH, <= -25 BEARISH, otherwise NEUTRAL.
 */
export function computeSignal(
  instrument: string,
  label: string,
  points: DailyPoint[],
  sourceName: string,
  sourceUrl: string,
  decimals = 4
): SignalResult | null {
  const clean = points.filter((p) => Number.isFinite(p.value) && p.value > 0);
  if (clean.length < 21) return null;
  const values = clean.map((p) => p.value);
  const last = values[values.length - 1];
  const s10 = sma(values, 10);
  const s20 = sma(values, 20);
  const r = rsi(values, 14);
  const mom = pctChange(values, 10);
  const reasons: string[] = [];
  let score = 0;
  if (s10 !== null) {
    score += last > s10 ? 25 : -25;
    reasons.push(`Close ${last > s10 ? "above" : "below"} the 10-session average (${round(s10, decimals)})`);
  }
  if (s20 !== null) {
    score += last > s20 ? 25 : -25;
    reasons.push(`Close ${last > s20 ? "above" : "below"} the 20-session average (${round(s20, decimals)})`);
  }
  if (s10 !== null && s20 !== null) {
    score += s10 > s20 ? 15 : -15;
    reasons.push(`10-session average ${s10 > s20 ? "above" : "below"} the 20-session average`);
  }
  if (mom !== null) {
    score += Math.max(-20, Math.min(20, mom * 4));
    reasons.push(`10-session momentum ${mom >= 0 ? "+" : ""}${round(mom, 2)}%`);
  }
  if (r !== null) {
    if (r > 75) { score -= 15; reasons.push(`RSI(14) ${round(r, 1)} — overbought, rule fades extremes`); }
    else if (r < 25) { score += 15; reasons.push(`RSI(14) ${round(r, 1)} — oversold, rule fades extremes`); }
    else if (r > 55) { score += 10; reasons.push(`RSI(14) ${round(r, 1)} — momentum tilts up`); }
    else if (r < 45) { score -= 10; reasons.push(`RSI(14) ${round(r, 1)} — momentum tilts down`); }
    else reasons.push(`RSI(14) ${round(r, 1)} — neutral zone`);
  }
  score = Math.round(Math.max(-100, Math.min(100, score)));
  const bias = score >= 25 ? "BULLISH" : score <= -25 ? "BEARISH" : "NEUTRAL";
  const last20 = values.slice(-20);
  const support = Math.min(...last20);
  const resistance = Math.max(...last20);
  const invalidation = bias === "BULLISH"
    ? `Bias is invalidated if a daily close falls below the 20-session average (${s20 !== null ? round(s20, decimals) : "—"}) or the 20-session low (${round(support, decimals)}).`
    : bias === "BEARISH"
      ? `Bias is invalidated if a daily close rises above the 20-session average (${s20 !== null ? round(s20, decimals) : "—"}) or the 20-session high (${round(resistance, decimals)}).`
      : "No directional bias: the rule needs a close beyond the 20-session range to turn directional.";
  return {
    instrument, label, bias, score,
    lastValue: round(last, decimals),
    lastDate: clean[clean.length - 1].date,
    change1dPct: pctChange(values, 1) === null ? null : round(pctChange(values, 1) as number, 3),
    change5dPct: pctChange(values, 5) === null ? null : round(pctChange(values, 5) as number, 3),
    sma10: s10 === null ? null : round(s10, decimals),
    sma20: s20 === null ? null : round(s20, decimals),
    rsi14: r === null ? null : round(r, 1),
    momentum10Pct: mom === null ? null : round(mom, 3),
    support20: round(support, decimals),
    resistance20: round(resistance, decimals),
    invalidation, reasons,
    history: clean.slice(-60).map((p) => ({ date: p.date, value: round(p.value, decimals) })),
    sourceName, sourceUrl
  };
}

// ------------------------------------------------------------------ ECB rates
export const ECB_HIST_90D_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml";
export const ECB_SOURCE = {
  name: "European Central Bank euro reference rates (Source: ECB statistics)",
  url: "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html"
};

/** Parse ECB eurofxref XML into date -> currency -> units per 1 EUR. */
export function parseEcbReferenceRates(xml: string): Map<string, Map<string, number>> {
  const byDate = new Map<string, Map<string, number>>();
  const dayPattern = /<Cube time="(\d{4}-\d{2}-\d{2})">([\s\S]*?)<\/Cube>/g;
  let day: RegExpExecArray | null;
  while ((day = dayPattern.exec(xml)) !== null) {
    const rates = new Map<string, number>();
    const ratePattern = /<Cube currency="([A-Z]{3})" rate="([0-9.]+)"\/>/g;
    let m: RegExpExecArray | null;
    while ((m = ratePattern.exec(day[2])) !== null) rates.set(m[1], Number(m[2]));
    if (rates.size) byDate.set(day[1], rates);
  }
  return byDate;
}

/**
 * Cross rate series from ECB EUR-based fixings. Pair "EUR/USD" is the USD
 * fixing itself; "GBP/USD" = USD-per-EUR / GBP-per-EUR; "USD/JPY" =
 * JPY-per-EUR / USD-per-EUR. Labelled on the site as a Meridian FX
 * calculation from ECB reference rates.
 */
export function crossRateSeries(
  byDate: Map<string, Map<string, number>>,
  base: string,
  quote: string
): DailyPoint[] {
  const points: DailyPoint[] = [];
  for (const date of [...byDate.keys()].sort()) {
    const rates = byDate.get(date) as Map<string, number>;
    const perEur = (ccy: string) => (ccy === "EUR" ? 1 : rates.get(ccy));
    const b = perEur(base);
    const q = perEur(quote);
    if (b && q) points.push({ date, value: q / b });
  }
  return points;
}

/** Currency strength: % change of each currency vs EUR over N sessions (ECB fixings). */
export function currencyStrength(
  byDate: Map<string, Map<string, number>>,
  currencies: string[],
  sessionsBack = 5
): Array<{ currency: string; changePct: number | null; lastDate: string | null }> {
  return currencies.map((currency) => {
    if (currency === "EUR") {
      const dates = [...byDate.keys()].sort();
      return { currency, changePct: 0, lastDate: dates[dates.length - 1] ?? null };
    }
    const series = crossRateSeries(byDate, currency, "EUR"); // EUR per 1 unit of currency
    const values = series.map((p) => p.value);
    const change = pctChange(values, sessionsBack);
    return {
      currency,
      changePct: change === null ? null : round(change, 3),
      lastDate: series[series.length - 1]?.date ?? null
    };
  }).sort((a, b) => (b.changePct ?? -Infinity) - (a.changePct ?? -Infinity));
}

// ------------------------------------------------------- Fed H.10 dollar index
export const FED_H10_ZIP_URL =
  "https://www.federalreserve.gov/datadownload/Output.aspx?rel=H10&filetype=zip";
export const FED_H10_SOURCE = {
  name: "Board of Governors of the Federal Reserve System, H.10 Nominal Broad Dollar Index",
  url: "https://www.federalreserve.gov/releases/h10/"
};

/** Minimal ZIP reader (stored + deflate entries) — avoids a new dependency. */
export function unzipEntry(zip: Buffer, entryName: string): Buffer | null {
  let offset = 0;
  while (offset + 30 <= zip.length) {
    if (zip.readUInt32LE(offset) !== 0x04034b50) break; // local file header
    const method = zip.readUInt16LE(offset + 8);
    const compressedSize = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const name = zip.subarray(offset + 30, offset + 30 + nameLength).toString("utf8");
    const dataStart = offset + 30 + nameLength + extraLength;
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    if (name === entryName) {
      return method === 8 ? inflateRawSync(data) : Buffer.from(data);
    }
    offset = dataStart + compressedSize;
  }
  return null;
}

/** Extract one series (e.g. JRXWTFB_N.B) from the H.10 SDMX-ML data file. */
export function parseFedH10Series(xml: string, seriesName: string): DailyPoint[] {
  const marker = `SERIES_NAME="${seriesName}"`;
  const start = xml.indexOf(marker);
  if (start < 0) return [];
  const end = xml.indexOf("</kf:Series>", start);
  const block = xml.slice(start, end < 0 ? undefined : end);
  const points: DailyPoint[] = [];
  const obsPattern = /OBS_VALUE="([0-9.]+)" TIME_PERIOD="(\d{4}-\d{2}-\d{2})"/g;
  let m: RegExpExecArray | null;
  while ((m = obsPattern.exec(block)) !== null) {
    points.push({ date: m[2], value: Number(m[1]) });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date));
}

// ------------------------------------------------------------------- fetching
const CACHE_MS = 6 * 60 * 60 * 1000;
let cache: { at: number; signals: SignalResult[]; strength: ReturnType<typeof currencyStrength>; errors: string[] } | null = null;

async function fetchText(url: string, userAgent: string): Promise<string> {
  const response = await fetch(url, { headers: { "user-agent": userAgent } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.text();
}

const PAIRS: Array<{ pair: string; label: string; decimals: number }> = [
  { pair: "EUR/USD", label: "Euro vs US dollar", decimals: 4 },
  { pair: "GBP/USD", label: "British pound vs US dollar", decimals: 4 },
  { pair: "USD/JPY", label: "US dollar vs Japanese yen", decimals: 2 },
  { pair: "AUD/USD", label: "Australian dollar vs US dollar", decimals: 4 },
  { pair: "NZD/USD", label: "New Zealand dollar vs US dollar", decimals: 4 },
  { pair: "USD/CAD", label: "US dollar vs Canadian dollar", decimals: 4 },
  { pair: "USD/CHF", label: "US dollar vs Swiss franc", decimals: 4 },
  { pair: "USD/CNY", label: "US dollar vs Chinese yuan", decimals: 4 }
];

export async function getDailySignals(userAgent: string) {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const signals: SignalResult[] = [];
  let strength: ReturnType<typeof currencyStrength> = [];

  // ECB reference-rate pairs + currency strength. A failure here leaves the
  // section empty (never fabricated) and is reported to the caller.
  const errors: string[] = [];
  try {
    const xml = await fetchText(ECB_HIST_90D_URL, userAgent);
    const byDate = parseEcbReferenceRates(xml);
    for (const { pair, label, decimals } of PAIRS) {
      const [base, quote] = pair.split("/");
      const signal = computeSignal(
        pair, label, crossRateSeries(byDate, base, quote),
        `${ECB_SOURCE.name} — cross rate calculated by Meridian FX`, ECB_SOURCE.url, decimals
      );
      if (signal) signals.push(signal);
    }
    strength = currencyStrength(byDate, ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "CNY"]);
  } catch (error) {
    errors.push(`ECB reference rates: ${error instanceof Error ? error.message : String(error)}`);
  }

  // Fed H.10 broad dollar index (the "USD index" instrument).
  try {
    const response = await fetch(FED_H10_ZIP_URL, { headers: { "user-agent": userAgent } });
    if (!response.ok) throw new Error(`H.10 download returned ${response.status}`);
    const zip = Buffer.from(await response.arrayBuffer());
    const xmlBuffer = unzipEntry(zip, "H10_data.xml");
    if (!xmlBuffer) throw new Error("H10_data.xml not found in download");
    const points = parseFedH10Series(xmlBuffer.toString("utf8"), "JRXWTFB_N.B");
    const signal = computeSignal(
      "USD INDEX (BROAD)", "US dollar broad index (Fed H.10, Jan 1997 = 100)",
      points.slice(-120), FED_H10_SOURCE.name, FED_H10_SOURCE.url, 2
    );
    if (signal) signals.unshift(signal);
  } catch (error) {
    errors.push(`Fed H.10: ${error instanceof Error ? error.message : String(error)}`);
  }

  const result = { at: Date.now(), signals, strength, errors };
  if (signals.length) cache = result;
  return result;
}
