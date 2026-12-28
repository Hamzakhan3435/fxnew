import { describe, expect, it, vi } from "vitest";
import { TtlCache } from "./cache.js";

describe("TtlCache stale fallback", () => {
  it("serves fresh values, then stale values after expiry", () => {
    vi.useFakeTimers();
    try {
      const cache = new TtlCache(1_000);
      cache.set("events", { data: [1] });
      expect(cache.get("events")).toEqual({ data: [1] });
      vi.advanceTimersByTime(2_000);
      expect(cache.get("events")).toBeUndefined();
      // Expired but retained: public endpoints serve this real payload
      // instead of an error while the database pooler is saturated.
      expect(cache.getStale("events")).toEqual({ data: [1] });
      cache.set("news", { data: [2] });
      cache.expireAll();
      expect(cache.get("news")).toBeUndefined();
      expect(cache.getStale("news")).toEqual({ data: [2] });
      cache.clear();
      expect(cache.getStale("events")).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
