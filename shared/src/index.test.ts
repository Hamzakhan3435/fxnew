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
