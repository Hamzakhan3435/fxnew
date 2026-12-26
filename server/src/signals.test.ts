import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import {
  computeSignal, crossRateSeries, currencyStrength, parseEcbReferenceRates,
  parseFedH10Series, rsi, sma, unzipEntry, type DailyPoint
} from "./signals.js";

const rising: DailyPoint[] = Array.from({ length: 40 }, (_, i) => ({
  date: `2026-11-${String(i + 1).padStart(2, "0")}`,
  value: 100 + i
}));

describe("signal math", () => {
  it("computes SMA and RSI from real closes only", () => {
    expect(sma([1, 2, 3, 4], 2)).toBe(3.5);
    expect(sma([1], 10)).toBeNull();
    expect(rsi(rising.map((p) => p.value))).toBe(100);
    expect(rsi([1, 2, 3])).toBeNull();
  });

  it("rising series gives bullish bias with reasons and invalidation", () => {
    const signal = computeSignal("TEST", "Test", rising, "Source", "https://example.com", 2);
    expect(signal?.bias).toBe("BULLISH");
    expect(signal?.score).toBeGreaterThanOrEqual(25);
    expect(signal?.reasons.length).toBeGreaterThan(2);
    expect(signal?.invalidation).toContain("invalidated");
    expect(signal?.support20).toBe(120);
    expect(signal?.resistance20).toBe(139);
  });

  it("refuses to invent a signal from insufficient history", () => {
    expect(computeSignal("TEST", "Test", rising.slice(0, 10), "S", "https://example.com")).toBeNull();
  });
});

describe("ECB reference-rate parsing (test fixture only)", () => {
  const xml = `<?xml version="1.0"?><gesmes:Envelope><Cube>
    <Cube time="2026-12-23"><Cube currency="USD" rate="1.10"/><Cube currency="GBP" rate="0.85"/></Cube>
    <Cube time="2026-12-24"><Cube currency="USD" rate="1.12"/><Cube currency="GBP" rate="0.84"/></Cube>
  </Cube></gesmes:Envelope>`;

  it("parses fixings and derives labelled cross rates", () => {
    const byDate = parseEcbReferenceRates(xml);
    expect(byDate.get("2026-12-24")?.get("USD")).toBe(1.12);
    const eurusd = crossRateSeries(byDate, "EUR", "USD");
    expect(eurusd[1].value).toBeCloseTo(1.12);
    const gbpusd = crossRateSeries(byDate, "GBP", "USD");
    expect(gbpusd[1].value).toBeCloseTo(1.12 / 0.84);
  });

  it("currency strength is null without enough history, never invented", () => {
    const strength = currencyStrength(parseEcbReferenceRates(xml), ["USD", "EUR"]);
    expect(strength.find((s) => s.currency === "USD")?.changePct).toBeNull();
    expect(strength.find((s) => s.currency === "EUR")?.changePct).toBe(0);
  });
});

describe("Fed H.10 parsing (test fixture only)", () => {
  it("extracts only the requested series", () => {
    const xml = `<kf:Series SERIES_NAME="JRXWTFB_N.B">
      <frb:Obs OBS_VALUE="101.5" TIME_PERIOD="2026-12-18" />
      <frb:Obs OBS_VALUE="101.9" TIME_PERIOD="2026-12-21" />
    </kf:Series><kf:Series SERIES_NAME="OTHER">
      <frb:Obs OBS_VALUE="9" TIME_PERIOD="2026-12-21" /></kf:Series>`;
    const points = parseFedH10Series(xml, "JRXWTFB_N.B");
    expect(points).toEqual([
      { date: "2026-12-18", value: 101.5 },
      { date: "2026-12-21", value: 101.9 }
    ]);
  });

  it("unzips a deflated entry without external dependencies", () => {
    const content = Buffer.from("hello meridian");
    const compressed = deflateRawSync(content);
    const name = Buffer.from("H10_data.xml");
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(content.length, 22);
    header.writeUInt16LE(name.length, 26);
    const zip = Buffer.concat([header, name, compressed]);
    expect(unzipEntry(zip, "H10_data.xml")?.toString()).toBe("hello meridian");
    expect(unzipEntry(zip, "missing.xml")).toBeNull();
  });
});
