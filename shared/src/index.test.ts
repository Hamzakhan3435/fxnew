import { describe, expect, it } from "vitest";
import { filterEvents, isInSession, sessionWindowUtc, type EventDTO } from "./index.js";

const event = (patch: Partial<EventDTO>): EventDTO => ({
  id: "1", title: "Consumer Price Index", description: "", currency: "USD",
  impact: "HIGH", scheduledAt: "2026-06-15T12:30:00.000Z", referencePeriod: "2026-05",
  actual: null, forecast: null, forecastSource: null,
  previous: 0.1, unit: "%", relatedPair: "EUR/USD", priceReactionPips: null,
  status: "scheduled", sourceName: "BLS", sourceUrl: null, indicatorSlug: "us-cpi-mm", ...patch
});

describe("filters", () => {
  it("applies currency, impact, search and date filters", () => {
    const rows = [event({}), event({ id: "2", currency: "EUR", impact: "LOW", title: "Retail Sales" })];
    expect(filterEvents(rows, { currencies: ["USD"], impacts: ["HIGH"], search: "consumer" })).toHaveLength(1);
    expect(filterEvents(rows, { currencies: [], impacts: [], from: "2026-06-16T00:00:00Z" })).toHaveLength(0);
  });
});

describe("session time conversion", () => {
  it("uses BST for London in summer and GMT in winter", () => {
    expect(sessionWindowUtc("2026-06-15", "LONDON").start.toISOString()).toBe("2026-06-15T07:00:00.000Z");
    expect(sessionWindowUtc("2026-01-15", "LONDON").start.toISOString()).toBe("2026-01-15T08:00:00.000Z");
  });
  it("uses EDT for New York in summer and EST in winter", () => {
    expect(sessionWindowUtc("2026-06-15", "NEW_YORK").start.toISOString()).toBe("2026-06-15T12:00:00.000Z");
    expect(sessionWindowUtc("2026-01-15", "NEW_YORK").start.toISOString()).toBe("2026-01-15T13:00:00.000Z");
    expect(isInSession(new Date("2026-06-15T12:30:00Z"), "NEW_YORK")).toBe(true);
    expect(isInSession(new Date("2026-01-15T12:30:00Z"), "NEW_YORK")).toBe(false);
  });
});

import { adsterraZoneKey, buildShareLinks, isValidAdScriptUrl, parseAdNetwork, shouldLoadAd } from "./index.js";

describe("ad gating", () => {
  const zone = "https://www.highperformanceformat.com/abc123/invoke.js";
  it("never loads when disabled or without consent", () => {
    expect(shouldLoadAd({ enabled: false, consent: true, network: "adsterra", adsterraScriptUrl: zone })).toBe(false);
    expect(shouldLoadAd({ enabled: true, consent: false, network: "adsterra", adsterraScriptUrl: zone })).toBe(false);
    expect(shouldLoadAd({ enabled: true, consent: false, network: "adsense", adsenseClientId: "ca-pub-1", adsenseSlotId: "2" })).toBe(false);
  });
  it("loads adsterra only with a valid https zone script", () => {
    expect(shouldLoadAd({ enabled: true, consent: true, network: "adsterra", adsterraScriptUrl: zone })).toBe(true);
    expect(shouldLoadAd({ enabled: true, consent: true, network: "adsterra", adsterraScriptUrl: null })).toBe(false);
    expect(shouldLoadAd({ enabled: true, consent: true, network: "adsterra", adsterraScriptUrl: "javascript:alert(1)" })).toBe(false);
    expect(shouldLoadAd({ enabled: true, consent: true, network: "adsterra", adsterraScriptUrl: "http://example.com/x/invoke.js" })).toBe(false);
  });
  it("keeps the adsense path intact", () => {
    expect(shouldLoadAd({ enabled: true, consent: true, network: "adsense", adsenseClientId: "ca-pub-1", adsenseSlotId: "2" })).toBe(true);
    expect(shouldLoadAd({ enabled: true, consent: true, network: "adsense", adsenseClientId: "ca-pub-1" })).toBe(false);
    expect(parseAdNetwork("Adsterra")).toBe("adsterra");
    expect(parseAdNetwork(undefined)).toBe("adsense");
    expect(parseAdNetwork("something-else")).toBe("adsense");
  });
  it("validates script URLs and extracts the zone key", () => {
    expect(isValidAdScriptUrl(zone)).toBe(true);
    expect(isValidAdScriptUrl("https://user:pass@example.com/a/invoke.js")).toBe(false);
    expect(isValidAdScriptUrl("https://example.com/a/page.html")).toBe(false);
    expect(isValidAdScriptUrl("")).toBe(false);
    expect(adsterraZoneKey(zone)).toBe("abc123");
  });
  it("accepts the newer extensionless Adsterra script URL format", () => {
    const modern = "https://cdn.example.org/22/0123456789abcdef0123456789abcdef";
    expect(isValidAdScriptUrl(modern)).toBe(true);
    expect(adsterraZoneKey(modern)).toBe("0123456789abcdef0123456789abcdef");
    expect(shouldLoadAd({ enabled: true, consent: true, network: "adsterra", adsterraScriptUrl: modern })).toBe(true);
    expect(isValidAdScriptUrl("https://cdn.example.org/22/not-a-key")).toBe(false);
    expect(isValidAdScriptUrl("https://cdn.example.org/abc/0123456789abcdef0123456789abcdef")).toBe(false);
    expect(isValidAdScriptUrl("http://cdn.example.org/22/0123456789abcdef0123456789abcdef")).toBe(false);
  });
});

describe("share links", () => {
  it("builds encoded organic share URLs", () => {
    const links = buildShareLinks("https://fxnewsignal.vercel.app/signals", "Daily Signals & bias");
    expect(links.map((l) => l.label)).toEqual(["WhatsApp", "Telegram", "X", "Facebook"]);
    for (const link of links) {
      expect(link.href).toContain(encodeURIComponent("https://fxnewsignal.vercel.app/signals"));
      expect(link.href.startsWith("https://")).toBe(true);
    }
  });
});

import { calendarEmptyFallback } from "./index.js";

describe("calendar empty fallback", () => {
  it("shows upcoming events on the untouched default view in a quiet week", () => {
    expect(calendarEmptyFallback({ isDefaultView: true, resultCount: 0, upcomingCount: 79 }))
      .toBe("upcoming");
  });
  it("keeps an honest empty state with a hint for explicit filter choices", () => {
    expect(calendarEmptyFallback({ isDefaultView: false, resultCount: 0, upcomingCount: 3 }))
      .toBe("hint");
  });
  it("does nothing when the selected range has events", () => {
    expect(calendarEmptyFallback({ isDefaultView: true, resultCount: 5, upcomingCount: 79 }))
      .toBe("none");
  });
  it("does nothing when there are no upcoming events either", () => {
    expect(calendarEmptyFallback({ isDefaultView: true, resultCount: 0, upcomingCount: 0 }))
      .toBe("none");
    expect(calendarEmptyFallback({ isDefaultView: false, resultCount: 0, upcomingCount: 0 }))
      .toBe("none");
  });
});

import { isGatedPath, passwordStrength, safeNextPath } from "./index.js";

describe("auth gating (demo-first)", () => {
  it("gates full sections but keeps demo and legal pages public", () => {
    for (const path of ["/news", "/signals", "/markets", "/learn", "/watchlist",
      "/indicators", "/indicators/us-cpi-mm", "/events/abc", "/admin"]) {
      expect(isGatedPath(path)).toBe(true);
    }
    for (const path of ["/", "/auth", "/about", "/privacy", "/terms", "/contact", "/disclaimer"]) {
      expect(isGatedPath(path)).toBe(false);
    }
    expect(isGatedPath("/newsroom")).toBe(false);
  });
  it("only allows same-site post-login destinations", () => {
    expect(safeNextPath("/news")).toBe("/news");
    expect(safeNextPath("/indicators/us-cpi-mm")).toBe("/indicators/us-cpi-mm");
    expect(safeNextPath("https://evil.example/phish")).toBe("/watchlist");
    expect(safeNextPath("//evil.example")).toBe("/watchlist");
    expect(safeNextPath("/\\evil.example")).toBe("/watchlist");
    expect(safeNextPath("/auth")).toBe("/watchlist");
    expect(safeNextPath(null)).toBe("/watchlist");
    expect(safeNextPath(undefined)).toBe("/watchlist");
  });
  it("rates password strength honestly", () => {
    expect(passwordStrength("").score).toBe(0);
    expect(passwordStrength("short").label).toBe("Too short");
    expect(passwordStrength("password").score).toBeLessThan(3);
    expect(passwordStrength("Correct-Horse9!Battery").label).toBe("Strong");
  });
});
