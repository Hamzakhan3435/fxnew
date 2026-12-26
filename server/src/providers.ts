import {
  providerPayloadSchema,
  type ProviderEvent,
  type ProviderNews,
  type ProviderObservation,
  type ProviderPayload
} from "@meridian/shared";
import { inflateRawSync } from "node:zlib";
import { config } from "./config.js";

/**
 * EconomicDataProvider adapter interface. Every source — official free feeds
 * today, a licensed vendor later — returns the same normalized payload.
 * No provider here scrapes a site or invents values: missing data stays null.
 */
export interface EconomicDataProvider {
  readonly name: string;
  /** Return null when the provider is not configured (logged as SKIPPED). */
  fetchPayload(): Promise<ProviderPayload | null>;
}

export async function fetchWithRetry(url: string, init: RequestInit, attempts = 3): Promise<Response> {
  let lastError: Error = new Error("fetch failed");
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        headers: { "user-agent": config.INGESTION_USER_AGENT, ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(20_000)
      });
      if (response.ok) return response;
      lastError = new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
      // Non-retryable client errors fail fast instead of burning the retry budget.
      if (response.status < 500 && response.status !== 429) {
        (lastError as Error & { nonRetryable?: boolean }).nonRetryable = true;
        throw lastError;
      }
    } catch (error) {
      if ((error as { nonRetryable?: boolean }).nonRetryable) throw error;
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt === attempts) throw lastError;
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
  }
  throw lastError;
}

const empty = (): ProviderPayload => ({ events: [], observations: [], news: [] });

function pctChange(current: number, previous: number): number {
  return Math.round(((current / previous) - 1) * 100 * 100) / 100;
}

// ---------------------------------------------------------------- BLS (USD)
/** Parse the official BLS release calendar (iCalendar). Times are Eastern. */
export function parseBlsIcs(ics: string): ProviderEvent[] {
  const unfolded = ics.replace(/\r?\n[ \t]/g, "");
  const events: ProviderEvent[] = [];
  const wanted: Array<{ match: RegExp; slug: string | null; title: string; impact: "HIGH" | "MEDIUM"; unit: string }> = [
    { match: /Consumer Price Index/i, slug: "us-cpi-mm", title: "Consumer Price Index m/m", impact: "HIGH", unit: "%" },
    { match: /Employment Situation/i, slug: "us-nonfarm-payrolls", title: "Non-Farm Employment Change", impact: "HIGH", unit: "K" },
    { match: /Producer Price Index/i, slug: null, title: "Producer Price Index", impact: "MEDIUM", unit: "%" }
  ];
  for (const block of unfolded.split("BEGIN:VEVENT").slice(1)) {
    const summary = /^SUMMARY:(.+)$/m.exec(block)?.[1]?.trim() ?? "";
    const dtstart = /^DTSTART[^:]*:(.+)$/m.exec(block)?.[1]?.trim() ?? "";
    const uid = /^UID:(.+)$/m.exec(block)?.[1]?.trim() ?? `${summary}-${dtstart}`;
    const rule = wanted.find((w) => w.match.test(summary));
    if (!rule || !dtstart) continue;
    const scheduledAt = parseIcsDate(dtstart);
    if (!scheduledAt) continue;
    // BLS summaries carry no reference month; these monthly releases cover
    // the month before the release date (documented assumption in README).
    const referencePeriod = referencePeriodFromSummary(summary)
      ?? previousMonthPeriod(scheduledAt);
    events.push({
      externalUid: `bls-ics:${uid}`,
      indicatorSlug: rule.slug,
      title: rule.title,
      currency: "USD",
      impact: rule.impact,
      scheduledAt: scheduledAt.toISOString(),
      referencePeriod,
      actual: null, forecast: null, forecastSource: null, previous: null,
      unit: rule.unit,
      sourceName: "U.S. Bureau of Labor Statistics",
      sourceUrl: "https://www.bls.gov/schedule/"
    });
    if (rule.slug === "us-nonfarm-payrolls") {
      events.push({
        externalUid: `bls-ics:${uid}:unemployment`,
        indicatorSlug: "us-unemployment-rate",
        title: "Unemployment Rate",
        currency: "USD",
        impact: "HIGH",
        scheduledAt: scheduledAt.toISOString(),
        referencePeriod,
        actual: null, forecast: null, forecastSource: null, previous: null,
        unit: "%",
        sourceName: "U.S. Bureau of Labor Statistics",
        sourceUrl: "https://www.bls.gov/schedule/"
      });
    }
  }
  return events;
}

const MONTHS: Record<string, string> = {
  january: "01", february: "02", march: "03", april: "04", may: "05", june: "06",
  july: "07", august: "08", september: "09", october: "10", november: "11", december: "12"
};

export function previousMonthPeriod(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function referencePeriodFromSummary(summary: string): string | null {
  const match = /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/i.exec(summary);
  if (!match) return null;
  return `${match[2]}-${MONTHS[match[1].toLowerCase()]}`;
}

export function parseIcsDate(value: string): Date | null {
  const utc = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  if (utc) {
    const [, y, mo, d, h, mi, s] = utc.map(Number) as unknown as number[];
    return new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  }
  const local = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(value);
  if (local) {
    // BLS calendar times are Eastern Time (America/New_York).
    const [, y, mo, d, h, mi, s] = local.map(Number) as unknown as number[];
    return zonedToUtc(y, mo, d, h, mi, s, "America/New_York");
  }
  return null;
}

function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, timeZone: string): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const offset = (date: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(date);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"))
      - Math.floor(date.getTime() / 1000) * 1000;
  };
  let utc = guess - offset(new Date(guess));
  utc = guess - offset(new Date(utc));
  return new Date(utc);
}

interface BlsPoint { year: string; period: string; value: string }
interface BlsSeries { seriesID: string; data: BlsPoint[] }

export function blsObservations(series: BlsSeries[]): ProviderObservation[] {
  const byId = new Map(series.map((s) => [s.seriesID, [...s.data].sort((a, b) =>
    `${a.year}${a.period}`.localeCompare(`${b.year}${b.period}`))]));
  const out: ProviderObservation[] = [];
  const push = (slug: string, period: string, value: number) => {
    const [year, month] = period.split("-").map(Number);
    out.push({
      indicatorSlug: slug, period,
      periodStart: `${year}-${String(month).padStart(2, "0")}-01`,
      value, sourceName: "U.S. Bureau of Labor Statistics",
      sourceUrl: "https://www.bls.gov/developers/"
    });
  };
  const monthly = (id: string) => (byId.get(id) ?? []).filter((p) => /^M(0[1-9]|1[0-2])$/.test(p.period));
  const periodOf = (p: BlsPoint) => `${p.year}-${p.period.slice(1)}`;

  for (const [seriesId, slug] of [["CUSR0000SA0", "us-cpi-mm"], ["CUSR0000SA0L1E", "us-core-cpi-mm"]] as const) {
    const points = monthly(seriesId);
    for (let i = 1; i < points.length; i++) {
      const current = Number(points[i].value);
      const previous = Number(points[i - 1].value);
      if (Number.isFinite(current) && Number.isFinite(previous) && previous !== 0) {
        push(slug, periodOf(points[i]), pctChange(current, previous));
      }
    }
  }
  const payrolls = monthly("CES0000000001");
  for (let i = 1; i < payrolls.length; i++) {
    const diff = Number(payrolls[i].value) - Number(payrolls[i - 1].value);
    if (Number.isFinite(diff)) push("us-nonfarm-payrolls", periodOf(payrolls[i]), Math.round(diff));
  }
  for (const point of monthly("LNS14000000")) {
    const value = Number(point.value);
    if (Number.isFinite(value)) push("us-unemployment-rate", periodOf(point), value);
  }
  return out;
}

export class BlsProvider implements EconomicDataProvider {
  readonly name = "bls";
  async fetchPayload(): Promise<ProviderPayload> {
    const payload = empty();
    const year = new Date().getUTCFullYear();
    const response = await fetchWithRetry("https://api.bls.gov/publicAPI/v2/timeseries/data/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        seriesid: ["CUSR0000SA0", "CUSR0000SA0L1E", "CES0000000001", "LNS14000000"],
        startyear: String(year - 3),
        endyear: String(year),
        ...(config.BLS_API_KEY ? { registrationkey: config.BLS_API_KEY } : {})
      })
    });
    const json = (await response.json()) as { status: string; Results?: { series: BlsSeries[] } };
    if (json.status !== "REQUEST_SUCCEEDED" || !json.Results) {
      throw new Error(`BLS API status ${json.status}`);
    }
    payload.observations = blsObservations(json.Results.series);
    try {
      const icsResponse = await fetchWithRetry("https://www.bls.gov/schedule/news_release/bls.ics", {});
      payload.events = parseBlsIcs(await icsResponse.text());
    } catch {
      // Schedule feed can refuse automated traffic; observations still ingest
      // and the failure is visible because no upcoming BLS events appear.
      payload.events = [];
    }
    return providerPayloadSchema.parse(payload);
  }
}

// ------------------------------------------------------- Eurostat / ECB (EUR)
interface JsonStat {
  value: Record<string, number>;
  id: string[];
  size: number[];
  dimension: Record<string, { category: { index: Record<string, number> } }>;
}

export function eurostatObservations(
  dataset: JsonStat, slug: string, sourceName: string, sourceUrl: string
): ProviderObservation[] {
  const timeIndex = dataset.dimension.time?.category.index ?? {};
  const timePosition = dataset.id.indexOf("time");
  if (timePosition === -1) return [];
  const stride = dataset.size.slice(timePosition + 1).reduce((a, b) => a * b, 1);
  const out: ProviderObservation[] = [];
  for (const [period, position] of Object.entries(timeIndex)) {
    const value = dataset.value[String(position * stride)];
    if (typeof value !== "number") continue;
    const quarterly = /^(\d{4})-Q([1-4])$/.exec(period);
    const periodStart = quarterly
      ? `${quarterly[1]}-${String((Number(quarterly[2]) - 1) * 3 + 1).padStart(2, "0")}-01`
      : `${period}-01`;
    out.push({ indicatorSlug: slug, period, periodStart, value, sourceName, sourceUrl });
  }
  return out.sort((a, b) => a.periodStart.localeCompare(b.periodStart));
}

export class EurostatProvider implements EconomicDataProvider {
  readonly name = "eurostat";
  async fetchPayload(): Promise<ProviderPayload> {
    const payload = empty();
    const base = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data";
    const queries: Array<{ url: string; slug: string }> = [
      { url: `${base}/une_rt_m?format=JSON&lang=EN&geo=EA21&sex=T&age=TOTAL&unit=PC_ACT&s_adj=SA&lastTimePeriod=36`, slug: "eu-unemployment-rate" },
      { url: `${base}/namq_10_gdp?format=JSON&lang=EN&geo=EA20&na_item=B1GQ&unit=CLV_PCH_PRE&s_adj=SCA&lastTimePeriod=20`, slug: "eu-gdp-qq" }
    ];
    for (const { url, slug } of queries) {
      const response = await fetchWithRetry(url, {});
      const json = (await response.json()) as JsonStat;
      payload.observations.push(...eurostatObservations(
        json, slug, "Eurostat (source acknowledged per Eurostat reuse policy)",
        "https://ec.europa.eu/eurostat/help/copyright-notice"
      ));
    }
    return providerPayloadSchema.parse(payload);
  }
}

export function parseEcbCsv(csv: string, slug: string): ProviderObservation[] {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(",");
  const timeIdx = header.indexOf("TIME_PERIOD");
  const valueIdx = header.indexOf("OBS_VALUE");
  if (timeIdx === -1 || valueIdx === -1) return [];
  const out: ProviderObservation[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const period = cells[timeIdx];
    const value = Number(cells[valueIdx]);
    if (!period || !Number.isFinite(value)) continue;
    const periodStart = /^\d{4}-\d{2}$/.test(period) ? `${period}-01` : period;
    out.push({
      indicatorSlug: slug, period, periodStart, value,
      sourceName: "European Central Bank (ECB Data Portal)",
      sourceUrl: "https://data.ecb.europa.eu/"
    });
  }
  return out;
}

export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') { current += '"'; i++; }
      else if (char === '"') quoted = false;
      else current += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { cells.push(current); current = ""; }
    else current += char;
  }
  cells.push(current);
  return cells;
}

export class EcbProvider implements EconomicDataProvider {
  readonly name = "ecb";
  async fetchPayload(): Promise<ProviderPayload> {
    const payload = empty();
    const series: Array<{ key: string; slug: string }> = [
      { key: "FM/B.U2.EUR.4F.KR.DFR.LEV", slug: "eu-deposit-facility-rate" },
      { key: "ICP/M.U2.N.000000.4.ANR", slug: "eu-hicp-yy" }
    ];
    for (const { key, slug } of series) {
      const response = await fetchWithRetry(
        `https://data-api.ecb.europa.eu/service/data/${key}?format=csvdata&lastNObservations=60`, {}
      );
      payload.observations.push(...parseEcbCsv(await response.text(), slug));
    }
    return providerPayloadSchema.parse(payload);
  }
}

// ----------------------------------------------------------------- BEA (USD)
interface BeaRow { LineNumber: string; LineDescription: string; TimePeriod: string; DataValue: string }

export function beaObservations(rows: BeaRow[], slug: string, lineNumber: string): ProviderObservation[] {
  const out: ProviderObservation[] = [];
  for (const row of rows) {
    if (row.LineNumber !== lineNumber) continue;
    const value = Number(row.DataValue.replace(/,/g, ""));
    if (!Number.isFinite(value)) continue;
    const quarterly = /^(\d{4})Q([1-4])$/.exec(row.TimePeriod);
    const monthly = /^(\d{4})M(\d{2})$/.exec(row.TimePeriod);
    if (!quarterly && !monthly) continue;
    const period = quarterly ? `${quarterly[1]}-Q${quarterly[2]}` : `${monthly![1]}-${monthly![2]}`;
    const periodStart = quarterly
      ? `${quarterly[1]}-${String((Number(quarterly[2]) - 1) * 3 + 1).padStart(2, "0")}-01`
      : `${monthly![1]}-${monthly![2]}-01`;
    out.push({
      indicatorSlug: slug, period, periodStart, value,
      sourceName: "U.S. Bureau of Economic Analysis",
      sourceUrl: "https://apps.bea.gov/API/docs/index.htm"
    });
  }
  return out;
}

/** BEA needs a free registered UserID; without BEA_API_KEY this is SKIPPED. */
export class BeaProvider implements EconomicDataProvider {
  readonly name = "bea";
  async fetchPayload(): Promise<ProviderPayload | null> {
    if (!config.BEA_API_KEY) return null;
    const payload = empty();
    const year = new Date().getUTCFullYear();
    const tables: Array<{ table: string; frequency: string; slug: string; line: string }> = [
      { table: "T10101", frequency: "Q", slug: "us-gdp-qq", line: "1" },
      { table: "T20804", frequency: "M", slug: "us-pce-price-index", line: "1" }
    ];
    for (const { table, frequency, slug, line } of tables) {
      const params = new URLSearchParams({
        UserID: config.BEA_API_KEY,
        method: "GetData",
        DataSetName: "NIPA",
        TableName: table,
        Frequency: frequency,
        Year: `${year - 3},${year - 2},${year - 1},${year}`,
        ResultFormat: "JSON"
      });
      const response = await fetchWithRetry(`https://apps.bea.gov/api/data/?${params}`, {});
      const json = (await response.json()) as {
        BEAAPI?: { Results?: { Data?: BeaRow[] }; Error?: { APIErrorDescription?: string } };
      };
      if (json.BEAAPI?.Error) throw new Error(`BEA API: ${json.BEAAPI.Error.APIErrorDescription ?? "error"}`);
      payload.observations.push(...beaObservations(json.BEAAPI?.Results?.Data ?? [], slug, line));
    }
    return providerPayloadSchema.parse(payload);
  }
}

// ------------------------------------------- Bank of England / Canada rates
/** Daily policy-rate series collapse to the first value + each change. */
export function rateChangeObservations(
  points: Array<{ date: string; value: number }>,
  slug: string, sourceName: string, sourceUrl: string
): ProviderObservation[] {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const out: ProviderObservation[] = [];
  for (const point of sorted) {
    if (out.length && out[out.length - 1].value === point.value) continue;
    out.push({
      indicatorSlug: slug, period: point.date, periodStart: point.date,
      value: point.value, sourceName, sourceUrl
    });
  }
  return out;
}

const BOE_MONTHS: Record<string, string> = {
  Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
  Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12"
};

/** Bank of England IADB CSV: DATE,IUDBEDR rows like "05 Nov 2026,4". */
export function parseBoeCsv(csv: string): ProviderObservation[] {
  const points: Array<{ date: string; value: number }> = [];
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const match = /^(\d{2}) ([A-Z][a-z]{2}) (\d{4}),([\d.]+)$/.exec(line.trim());
    if (!match || !BOE_MONTHS[match[2]]) continue;
    points.push({ date: `${match[3]}-${BOE_MONTHS[match[2]]}-${match[1]}`, value: Number(match[4]) });
  }
  return rateChangeObservations(points, "gb-bank-rate",
    "Bank of England (Statistical Interactive Database, series IUDBEDR)",
    "https://www.bankofengland.co.uk/boeapps/database/");
}

export class BoeProvider implements EconomicDataProvider {
  readonly name = "boe";
  async fetchPayload(): Promise<ProviderPayload> {
    const payload = empty();
    const from = new Date();
    from.setUTCFullYear(from.getUTCFullYear() - 3);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const dateFrom = `01/${months[from.getUTCMonth()]}/${from.getUTCFullYear()}`;
    const params = new URLSearchParams({
      "csv.x": "yes", Datefrom: dateFrom, Dateto: "now",
      SeriesCodes: "IUDBEDR", CSVF: "TN", UsingCodes: "Y", VPD: "Y", VFD: "N"
    });
    const response = await fetchWithRetry(
      `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?${params}`, {}
    );
    payload.observations = parseBoeCsv(await response.text());
    return providerPayloadSchema.parse(payload);
  }
}

interface BocObservation { d: string; V39079?: { v: string } }

/** Bank of Canada Valet JSON: observations[].d + V39079.v (policy rate, %). */
export function bocObservations(observations: BocObservation[]): ProviderObservation[] {
  const points = observations.flatMap((o) => {
    const value = Number(o.V39079?.v);
    return /^\d{4}-\d{2}-\d{2}$/.test(o.d) && Number.isFinite(value)
      ? [{ date: o.d, value }] : [];
  });
  return rateChangeObservations(points, "ca-policy-rate",
    "Bank of Canada (Valet API, series V39079)",
    "https://www.bankofcanada.ca/valet-api-how-to/");
}

export class BocProvider implements EconomicDataProvider {
  readonly name = "boc";
  async fetchPayload(): Promise<ProviderPayload> {
    const payload = empty();
    const from = new Date();
    from.setUTCFullYear(from.getUTCFullYear() - 3);
    const start = from.toISOString().slice(0, 10);
    const response = await fetchWithRetry(
      `https://www.bankofcanada.ca/valet/observations/V39079/json?start_date=${start}`, {}
    );
    const json = (await response.json()) as { observations?: BocObservation[] };
    payload.observations = bocObservations(json.observations ?? []);
    return providerPayloadSchema.parse(payload);
  }
}

// ------------------------------------------- BIS policy rates (JPY/AUD/NZD/CHF)
/**
 * BIS central bank policy rates (dataflow WS_CBPOL), bulk "csv_col" file:
 * one row per series, one column per day. The BIS Data Portal terms permit
 * unrestricted use of its statistics provided the BIS is cited as source, no
 * endorsement is implied, and users of a commercial product are not charged
 * extra for the statistics; the WS_CBPOL documentation additionally requires
 * quoting the appropriate national source, so both are named on every
 * observation. Daily data are released around mid-week and can lag the
 * national announcement by days (documented in README).
 */
const BIS_POLICY_RATES: Record<string, { slug: string; nationalSource: string }> = {
  JP: { slug: "jp-policy-rate", nationalSource: "Bank of Japan" },
  AU: { slug: "au-cash-rate", nationalSource: "Reserve Bank of Australia" },
  NZ: { slug: "nz-ocr", nationalSource: "Reserve Bank of New Zealand" },
  CH: { slug: "ch-policy-rate", nationalSource: "Swiss National Bank" }
};

/** Extract the single .csv entry from a ZIP archive (stored or deflated). */
export function extractZipCsv(archive: Buffer): string {
  // Locate the End Of Central Directory record (last 64KiB + comment).
  let eocd = -1;
  for (let i = archive.length - 22; i >= Math.max(0, archive.length - 65_557); i--) {
    if (archive.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error("BIS bulk file is not a ZIP archive");
  const entries = archive.readUInt16LE(eocd + 10);
  let offset = archive.readUInt32LE(eocd + 16);
  for (let entry = 0; entry < entries; entry++) {
    if (archive.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error("BIS bulk ZIP central directory is corrupt");
    }
    const method = archive.readUInt16LE(offset + 10);
    const compressedSize = archive.readUInt32LE(offset + 20);
    const nameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    const localOffset = archive.readUInt32LE(offset + 42);
    const name = archive.toString("utf8", offset + 46, offset + 46 + nameLength);
    if (name.toLowerCase().endsWith(".csv")) {
      if (archive.readUInt32LE(localOffset) !== 0x04034b50) {
        throw new Error("BIS bulk ZIP local header is corrupt");
      }
      const dataStart = localOffset + 30
        + archive.readUInt16LE(localOffset + 26)
        + archive.readUInt16LE(localOffset + 28);
      const compressed = archive.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) return compressed.toString("utf8");
      if (method === 8) return inflateRawSync(compressed).toString("utf8");
      throw new Error(`Unsupported ZIP compression method ${method} in BIS bulk file`);
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error("BIS bulk ZIP contains no CSV entry");
}

/**
 * Parse the WS_CBPOL csv_col layout: FREQ, REF_AREA and SOURCE_REF columns,
 * then one column per day (YYYY-MM-DD). Only daily JP/AU/NZ/CH rows on or
 * after `since` are kept; blank and "NaN" cells (weekends/holidays in some
 * series) are ignored, and each series collapses to its rate changes.
 */
export function parseBisPolicyRatesCsv(csv: string, since: string): ProviderObservation[] {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0]);
  const freqIdx = header.indexOf("FREQ");
  const areaIdx = header.indexOf("REF_AREA");
  if (freqIdx === -1 || areaIdx === -1) return [];
  const dateColumns = header.flatMap((cell, index) =>
    /^\d{4}-\d{2}-\d{2}$/.test(cell) && cell >= since ? [{ index, date: cell }] : []);
  const out: ProviderObservation[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const series = BIS_POLICY_RATES[cells[areaIdx]];
    if (cells[freqIdx] !== "D" || !series) continue;
    const points = dateColumns.flatMap(({ index, date }) => {
      const raw = (cells[index] ?? "").trim();
      const value = Number(raw);
      return raw !== "" && Number.isFinite(value) ? [{ date, value }] : [];
    });
    out.push(...rateChangeObservations(points, series.slug,
      `Bank for International Settlements (BIS central bank policy rates, WS_CBPOL; national source: ${series.nationalSource})`,
      "https://data.bis.org/topics/CBPOL"));
  }
  return out;
}

export class BisProvider implements EconomicDataProvider {
  readonly name = "bis";
  async fetchPayload(): Promise<ProviderPayload> {
    const payload = empty();
    const from = new Date();
    from.setUTCFullYear(from.getUTCFullYear() - 3);
    const response = await fetchWithRetry(
      "https://data.bis.org/static/bulk/WS_CBPOL_csv_col.zip", {}
    );
    const csv = extractZipCsv(Buffer.from(await response.arrayBuffer()));
    payload.observations = parseBisPolicyRatesCsv(csv, from.toISOString().slice(0, 10));
    const covered = new Set(payload.observations.map((o) => o.indicatorSlug));
    const missing = Object.values(BIS_POLICY_RATES)
      .map((s) => s.slug).filter((slug) => !covered.has(slug));
    if (missing.length) {
      throw new Error(`BIS WS_CBPOL bulk file missing series: ${missing.join(", ")}`);
    }
    return providerPayloadSchema.parse(payload);
  }
}

// ------------------------------------------------------------ Official news
export function parseRss(xml: string, sourceName: string, currency: "USD" | "EUR"): ProviderNews[] {
  const items: ProviderNews[] = [];
  const decode = (text: string) => text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
  for (const block of xml.split(/<item[ >]/).slice(1)) {
    const title = decode(/<title>([\s\S]*?)<\/title>/.exec(block)?.[1] ?? "");
    const link = decode(/<link>([\s\S]*?)<\/link>/.exec(block)?.[1] ?? "");
    const description = decode(/<description>([\s\S]*?)<\/description>/.exec(block)?.[1] ?? "")
      .replace(/<[^>]+>/g, "").slice(0, 500);
    const pubDate = /<pubDate>([\s\S]*?)<\/pubDate>/.exec(block)?.[1]?.trim() ?? "";
    const published = pubDate ? new Date(pubDate) : null;
    if (!title || !link || !published || Number.isNaN(published.getTime())) continue;
    items.push({
      externalUid: `rss:${link}`,
      title,
      summary: description,
      sourceName,
      sourceUrl: link,
      currencies: [currency],
      publishedAt: published.toISOString()
    });
  }
  return items;
}

/**
 * Official central-bank press feeds. Only headline + short official summary +
 * link are stored (no article republication), with source attribution.
 */
export class OfficialNewsProvider implements EconomicDataProvider {
  readonly name = "official-news";
  async fetchPayload(): Promise<ProviderPayload> {
    const payload = empty();
    const feeds: Array<{ url: string; source: string; currency: "USD" | "EUR" }> = [
      { url: "https://www.federalreserve.gov/feeds/press_monetary.xml", source: "Board of Governors of the Federal Reserve System", currency: "USD" },
      { url: "https://www.ecb.europa.eu/rss/press.html", source: "European Central Bank", currency: "EUR" }
    ];
    const errors: string[] = [];
    for (const feed of feeds) {
      try {
        const response = await fetchWithRetry(feed.url, {});
        payload.news.push(...parseRss(await response.text(), feed.source, feed.currency));
      } catch (error) {
        errors.push(`${feed.source}: ${error instanceof Error ? error.message : "failed"}`);
      }
    }
    if (payload.news.length === 0 && errors.length) throw new Error(errors.join("; "));
    return providerPayloadSchema.parse(payload);
  }
}

export function allProviders(): EconomicDataProvider[] {
  return [new BlsProvider(), new EurostatProvider(), new EcbProvider(), new BeaProvider(), new BoeProvider(), new BocProvider(), new BisProvider(), new OfficialNewsProvider()];
}
