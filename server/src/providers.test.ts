import { describe, expect, it } from "vitest";
import {
  beaObservations, blsObservations, bocObservations, eurostatObservations,
  extractZipCsv, meetingScheduleEvents, mergeScheduleEvents, parseBisPolicyRatesCsv,
  blsMaintainedScheduleEvents, parseBlsIcs, parseBlsScheduleHtml, parseBoeCsv, parseEcbCsv, parseRss, upcomingWithin
} from "./providers.js";

// Fixtures only — never shipped as production data.
describe("official source parsers", () => {
  it("parses BLS iCalendar releases with Eastern times and reference periods", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:cpi-2026-12",
      "DTSTART;TZID=America/New_York:20261210T083000",
      "SUMMARY:Consumer Price Index for November 2026",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:empsit-2026-12",
      "DTSTART;TZID=America/New_York:20261204T083000",
      "SUMMARY:Employment Situation for November 2026",
      "END:VEVENT",
      "END:VCALENDAR"
    ].join("\r\n");
    const events = parseBlsIcs(ics);
    expect(events).toHaveLength(3); // CPI + payrolls + unemployment twin
    expect(events[0].scheduledAt).toBe("2026-12-10T13:30:00.000Z"); // 08:30 EST
    expect(events[0].referencePeriod).toBe("2026-11");
    expect(events[0].forecast).toBeNull();
  });

  it("derives CPI m/m, payroll change and unemployment from BLS series", () => {
    const observations = blsObservations([
      { seriesID: "CUSR0000SA0", data: [
        { year: "2026", period: "M10", value: "100" },
        { year: "2026", period: "M11", value: "100.3" }
      ]},
      { seriesID: "CES0000000001", data: [
        { year: "2026", period: "M10", value: "159000" },
        { year: "2026", period: "M11", value: "159180" }
      ]},
      { seriesID: "LNS14000000", data: [
        { year: "2026", period: "M11", value: "4.2" }
      ]}
    ]);
    expect(observations.find((o) => o.indicatorSlug === "us-cpi-mm")?.value).toBeCloseTo(0.3);
    expect(observations.find((o) => o.indicatorSlug === "us-nonfarm-payrolls")?.value).toBe(180);
    expect(observations.find((o) => o.indicatorSlug === "us-unemployment-rate")?.value).toBe(4.2);
  });

  it("decodes Eurostat JSON-stat time dimension", () => {
    const observations = eurostatObservations({
      value: { "0": 6.5, "1": 6.4 },
      id: ["freq", "geo", "time"],
      size: [1, 1, 2],
      dimension: { time: { category: { index: { "2026-10": 0, "2026-11": 1 } } } }
    }, "eu-unemployment-rate", "Eurostat", "https://ec.europa.eu/eurostat/");
    expect(observations.map((o) => o.value)).toEqual([6.5, 6.4]);
    expect(observations[1].periodStart).toBe("2026-11-01");
  });

  it("parses ECB SDMX-CSV including quoted commas", () => {
    const csv = 'KEY,TIME_PERIOD,OBS_VALUE,TITLE\nFM.B.U2.EUR.4F.KR.DFR.LEV,2026-06-11,2,"Rate, level"';
    const observations = parseEcbCsv(csv, "eu-deposit-facility-rate");
    expect(observations).toHaveLength(1);
    expect(observations[0].value).toBe(2);
  });

  it("maps BEA table rows by line number", () => {
    const observations = beaObservations([
      { LineNumber: "1", LineDescription: "Real GDP", TimePeriod: "2026Q3", DataValue: "2.8" },
      { LineNumber: "2", LineDescription: "Other", TimePeriod: "2026Q3", DataValue: "9.9" }
    ], "us-gdp-qq", "1");
    expect(observations).toHaveLength(1);
    expect(observations[0].period).toBe("2026-Q3");
    expect(observations[0].periodStart).toBe("2026-07-01");
  });

  it("collapses BoE daily Bank Rate to rate changes", () => {
    const csv = "DATE,IUDBEDR\n02 Nov 2026,3.75\n04 Nov 2026,3.75\n05 Nov 2026,4\n06 Nov 2026,4";
    const observations = parseBoeCsv(csv);
    expect(observations.map((o) => [o.period, o.value])).toEqual([
      ["2026-11-02", 3.75], ["2026-11-05", 4]
    ]);
    expect(observations[0].indicatorSlug).toBe("gb-bank-rate");
  });

  it("collapses Bank of Canada Valet policy rate to rate changes", () => {
    const observations = bocObservations([
      { d: "2026-12-23", V39079: { v: "2.75" } },
      { d: "2026-10-01", V39079: { v: "3" } },
      { d: "2026-10-02", V39079: { v: "3" } }
    ]);
    expect(observations.map((o) => [o.period, o.value])).toEqual([
      ["2026-10-01", 3], ["2026-12-23", 2.75]
    ]);
    expect(observations[0].indicatorSlug).toBe("ca-policy-rate");
  });

  it("collapses BIS daily policy rates to changes for JP/AU/NZ/CH, ignoring junk", () => {
    const header = "FREQ,Frequency,REF_AREA,Reference area,SOURCE_REF,2026-12-18,2026-12-19,2026-12-20,2026-12-21";
    const csv = [
      header,
      "D,Daily,JP,Japan,Bank of Japan,1.25,1.25,1.25,1.5",
      "D,Daily,AU,Australia,Reserve Bank of Australia,4.85,,NaN,4.85",
      "D,Daily,NZ,New Zealand,Reserve Bank of New Zealand,3,NaN,3,3",
      "D,Daily,CH,Switzerland,Swiss National Bank,0,0,0,0",
      "M,Monthly,JP,Japan,Bank of Japan,9,9,9,9",
      "D,Daily,XX,Nowhere,Nowhere,9,9,9,9",
      "junk row"
    ].join("\n");
    const observations = parseBisPolicyRatesCsv(csv, "2026-12-01");
    const bySlug = (slug: string) => observations
      .filter((o) => o.indicatorSlug === slug).map((o) => [o.period, o.value]);
    expect(bySlug("jp-policy-rate")).toEqual([["2026-12-18", 1.25], ["2026-12-21", 1.5]]);
    expect(bySlug("au-cash-rate")).toEqual([["2026-12-18", 4.85]]);
    expect(bySlug("nz-ocr")).toEqual([["2026-12-18", 3]]);
    expect(bySlug("ch-policy-rate")).toEqual([["2026-12-18", 0]]);
    expect(observations[0].sourceName).toContain("Bank for International Settlements");
    expect(observations[0].sourceName).toContain("Bank of Japan");
    // Columns before `since` are excluded entirely.
    expect(parseBisPolicyRatesCsv(csv, "2026-12-21")
      .filter((o) => o.indicatorSlug === "jp-policy-rate")
      .map((o) => [o.period, o.value])).toEqual([["2026-12-21", 1.5]]);
  });

  it("extracts the CSV entry from a stored ZIP archive", () => {
    const name = Buffer.from("WS_CBPOL_csv_col.csv");
    const data = Buffer.from("FREQ,REF_AREA\nD,JP\n");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(central.length + name.length, 12);
    eocd.writeUInt32LE(local.length + name.length + data.length, 16);
    const archive = Buffer.concat([local, name, data, central, name, eocd]);
    expect(extractZipCsv(archive)).toBe(data.toString());
    expect(() => extractZipCsv(Buffer.from("not a zip"))).toThrow();
  });

  it("parses official RSS headlines with source links only", () => {
    const xml = `<rss><channel><item><title><![CDATA[Federal Reserve issues FOMC statement]]></title>
      <link>https://www.federalreserve.gov/example.htm</link>
      <description>Statement</description><pubDate>Wed, 09 Dec 2026 19:00:00 GMT</pubDate></item></channel></rss>`;
    const news = parseRss(xml, "Federal Reserve", "USD");
    expect(news).toHaveLength(1);
    expect(news[0].sourceUrl).toContain("federalreserve.gov");
  });

  it("parses RSS 1.0/RDF central-bank feeds (dc:date) and dedupes by link", () => {
    const xml = `<rdf:RDF><item rdf:about="https://www.bankofcanada.ca/2026/12/example/">
      <title>Bank of Canada policy announcement</title>
      <link>https://www.bankofcanada.ca/2026/12/example/</link>
      <description>Official summary.</description>
      <dc:date>2026-12-09T09:47:11+00:00</dc:date></item>
      <item rdf:about="https://www.bankofcanada.ca/2026/12/example/">
      <title>Duplicate</title><link>https://www.bankofcanada.ca/2026/12/example/</link>
      <dc:date>2026-12-09T09:47:11+00:00</dc:date></item></rdf:RDF>`;
    const news = parseRss(xml, "Bank of Canada", "CAD");
    expect(news).toHaveLength(1);
    expect(news[0].currencies).toEqual(["CAD"]);
    expect(news[0].publishedAt).toBe("2026-12-09T09:47:11.000Z");
  });

  it("parses Atom feeds (BLS) with href links and caps the summary", () => {
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry>
      <title>CPI release</title><link href="https://www.bls.gov/news.release/archives/cpi_example.htm"/>
      <id>cpi-example</id><content>${"Official summary. ".repeat(60)}</content>
      <published>2026-12-10T08:00:44-05:00</published></entry></feed>`;
    const news = parseRss(xml, "U.S. Bureau of Labor Statistics", "USD");
    expect(news).toHaveLength(1);
    expect(news[0].sourceUrl).toContain("bls.gov");
    expect(news[0].summary.length).toBeLessThanOrEqual(500);
  });
  it("parses the official BLS 2027 schedule page with explicit reference months", () => {
    // Fixture shaped like bls.gov/schedule/2027/home.htm list view.
    const html = `<ul>
      <li>Friday, January 08, 2027 08:30 AM <strong>Employment Situation</strong> for December 2026</li>
      <li>Wednesday, January 13, 2027 08:30 AM <strong>Consumer Price Index</strong> for December 2026</li>
      <li>Thursday, January 14, 2027 08:30 AM <strong>Producer Price Index</strong> for December 2026</li>
      <li>Friday, July 02, 2027 08:30 AM <strong>Employment Situation</strong> for June 2027</li>
    </ul>`;
    const events = parseBlsScheduleHtml(html);
    expect(events).toHaveLength(6); // + unemployment twin for each Employment Situation
    const nfp = events.find((e) => e.indicatorSlug === "us-nonfarm-payrolls");
    expect(nfp?.scheduledAt).toBe("2027-01-08T13:30:00.000Z"); // 08:30 EST
    expect(nfp?.referencePeriod).toBe("2026-12");
    expect(nfp?.forecast).toBeNull();
    expect(events.find((e) => e.indicatorSlug === "us-cpi-mm")?.scheduledAt)
      .toBe("2027-01-13T13:30:00.000Z");
    // Summer release converts with EDT (UTC-4), not EST.
    expect(events.filter((e) => e.indicatorSlug === "us-nonfarm-payrolls")[1].scheduledAt)
      .toBe("2027-07-02T12:30:00.000Z");
  });

  it("merges schedule sources without duplicating the same release", () => {
    const html = "Friday, January 08, 2027 08:30 AM Employment Situation for December 2026";
    const schedule = parseBlsScheduleHtml(html);
    const ics = parseBlsIcs([
      "BEGIN:VEVENT", "UID:x", "DTSTART;TZID=America/New_York:20270108T083000",
      "SUMMARY:Employment Situation", "END:VEVENT"
    ].join("\r\n"));
    expect(mergeScheduleEvents(schedule, ics)).toHaveLength(2);
  });

  it("counts upcoming events inside the warning window only", () => {
    const events = parseBlsScheduleHtml(
      "Friday, January 08, 2027 08:30 AM Employment Situation for December 2026");
    expect(upcomingWithin(events, 30, new Date("2026-12-27T00:00:00Z"))).toBe(2);
    expect(upcomingWithin(events, 30, new Date("2026-11-01T00:00:00Z"))).toBe(0);
    expect(upcomingWithin([], 30, new Date("2026-12-27T00:00:00Z"))).toBe(0);
  });

  it("builds 2027 central-bank decision events with DST-correct UTC times", () => {
    const events = meetingScheduleEvents();
    expect(events).toHaveLength(59); // Fed 7 + ECB/BoE/BoC/BoJ/RBA/RBNZ 8 each + SNB 4
    const byUid = (uid: string) => events.find((e) => e.externalUid === uid);
    // Fed 14:00 EST = 19:00 UTC; July decision 14:00 EDT = 18:00 UTC.
    expect(byUid("official-schedule:us-federal-funds-rate:2027-01-27")?.scheduledAt)
      .toBe("2027-01-27T19:00:00.000Z");
    expect(byUid("official-schedule:us-federal-funds-rate:2027-07-28")?.scheduledAt)
      .toBe("2027-07-28T18:00:00.000Z");
    // No October 2027 FOMC decision (strategy meeting, no policy decision).
    expect(events.some((e) => e.indicatorSlug === "us-federal-funds-rate"
      && e.scheduledAt.startsWith("2027-10"))).toBe(false);
    // ECB 14:15 CET = 13:15 UTC; BoE 12:00 BST = 11:00 UTC; BoC 09:45 EST = 14:45 UTC.
    expect(byUid("official-schedule:eu-deposit-facility-rate:2027-02-04")?.scheduledAt)
      .toBe("2027-02-04T13:15:00.000Z");
    expect(byUid("official-schedule:gb-bank-rate:2027-06-17")?.scheduledAt)
      .toBe("2027-06-17T11:00:00.000Z");
    expect(byUid("official-schedule:ca-policy-rate:2027-01-27")?.scheduledAt)
      .toBe("2027-01-27T14:45:00.000Z");
    // BoJ has no fixed release time: titled Tentative, indicative 12:00 JST = 03:00 UTC.
    const boj = byUid("official-schedule:jp-policy-rate:2027-01-22");
    expect(boj?.scheduledAt).toBe("2027-01-22T03:00:00.000Z");
    expect(boj?.title).toContain("(Tentative)");
    expect(events.filter((e) => e.currency === "JPY")).toHaveLength(8);
    // RBA 14:30 AEDT (UTC+11) in Feb = 03:30 UTC; 14:30 AEST (UTC+10) in May = 04:30 UTC.
    expect(byUid("official-schedule:au-cash-rate:2027-02-09")?.scheduledAt)
      .toBe("2027-02-09T03:30:00.000Z");
    expect(byUid("official-schedule:au-cash-rate:2027-05-04")?.scheduledAt)
      .toBe("2027-05-04T04:30:00.000Z");
    // RBNZ 14:00 NZDT (UTC+13) in Feb = 01:00 UTC; 14:00 NZST (UTC+12) in May = 02:00 UTC.
    // 8 OCR decisions in 2027 (up from 7), first on 10 February.
    expect(byUid("official-schedule:nz-ocr:2027-02-10")?.scheduledAt)
      .toBe("2027-02-10T01:00:00.000Z");
    expect(byUid("official-schedule:nz-ocr:2027-05-05")?.scheduledAt)
      .toBe("2027-05-05T02:00:00.000Z");
    expect(events.filter((e) => e.currency === "NZD")).toHaveLength(8);
    // SNB quarterly: 09:30 CET = 08:30 UTC in March; 09:30 CEST = 07:30 UTC in June.
    expect(byUid("official-schedule:ch-policy-rate:2027-03-18")?.scheduledAt)
      .toBe("2027-03-18T08:30:00.000Z");
    expect(byUid("official-schedule:ch-policy-rate:2027-06-24")?.scheduledAt)
      .toBe("2027-06-24T07:30:00.000Z");
    expect(events.filter((e) => e.currency === "CHF")).toHaveLength(4);
    expect(events.every((e) => e.actual === null && e.forecast === null)).toBe(true);
  });

  it("maintained BLS 2027 fallback has verified January dates", () => {
    const events = blsMaintainedScheduleEvents(2027);
    expect(events).toHaveLength(48); // 12 each CPI/PPI + 12 payrolls + 12 unemployment
    const jan = events.filter((e) => e.scheduledAt.startsWith("2027-01"));
    expect(jan.map((e) => `${e.scheduledAt.slice(0, 10)} ${e.title}`).sort()).toEqual([
      "2027-01-08 Non-Farm Employment Change",
      "2027-01-08 Unemployment Rate",
      "2027-01-13 Consumer Price Index m/m",
      "2027-01-14 Producer Price Index"
    ]);
    expect(jan.every((e) => e.referencePeriod === "2026-12" && e.forecast === null)).toBe(true);
    expect(blsMaintainedScheduleEvents(2028)).toEqual([]);
  });

});
