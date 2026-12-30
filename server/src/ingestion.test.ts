import { describe, expect, it } from "vitest";
import type { ProviderEvent, ProviderNews, ProviderObservation } from "@meridian/shared";
import {
  acquireIngestionLock, runAllIngestion, runIngestion,
  type IngestionLockClient, type IngestionRepository
} from "./ingestion.js";

class MemoryRepository implements IngestionRepository {
  events = new Map<string, ProviderEvent>();
  observations = new Map<string, ProviderObservation>();
  news = new Map<string, ProviderNews>();
  logs: string[] = [];
  async upsertEvent(event: ProviderEvent): Promise<void> {
    const existing = this.events.get(event.externalUid);
    this.events.set(event.externalUid, {
      ...event,
      forecast: existing?.forecast ?? event.forecast,
      forecastSource: existing?.forecastSource ?? event.forecastSource
    });
  }
  async upsertObservation(o: ProviderObservation): Promise<void> {
    this.observations.set(`${o.indicatorSlug}:${o.period}`, o);
  }
  async upsertNews(item: ProviderNews): Promise<void> { this.news.set(item.externalUid, item); }
  async refreshActuals(): Promise<void> { /* covered by SQL in production */ }
  messages: string[] = [];
  async log(_p: string, status: "SUCCESS" | "FAILED" | "SKIPPED", message = ""): Promise<void> {
    this.logs.push(status);
    this.messages.push(message);
  }
}

const payload = {
  events: [{
    externalUid: "bls-ics:1", indicatorSlug: "us-cpi-mm", title: "Consumer Price Index m/m",
    currency: "USD" as const, impact: "HIGH" as const,
    scheduledAt: "2027-01-13T13:30:00.000Z", referencePeriod: "2026-12",
    actual: null, forecast: null, forecastSource: null, previous: null,
    unit: "%", sourceName: "BLS", sourceUrl: null
  }],
  observations: [{
    indicatorSlug: "us-cpi-mm", period: "2026-11", periodStart: "2026-11-01",
    value: 0.3, sourceName: "BLS", sourceUrl: null
  }],
  news: []
};

describe("ingestion upsert", () => {
  it("is idempotent and preserves admin-entered forecasts", async () => {
    const repository = new MemoryRepository();
    const provider = { name: "test", fetchPayload: async () => payload };
    await runIngestion(provider, repository);
    const stored = repository.events.get("bls-ics:1");
    if (stored) { stored.forecast = 0.2; stored.forecastSource = "Manual forecast (admin)"; }
    await runIngestion(provider, repository);
    expect(repository.events.size).toBe(1);
    expect(repository.observations.size).toBe(1);
    expect(repository.events.get("bls-ics:1")?.forecast).toBe(0.2);
    expect(repository.logs).toEqual(["SUCCESS", "SUCCESS"]);
  });

  it("logs SKIPPED for unconfigured providers and FAILED without losing data", async () => {
    const repository = new MemoryRepository();
    const skipped = await runIngestion(
      { name: "bea", fetchPayload: async () => null }, repository);
    expect(skipped.status).toBe("SKIPPED");
    await runIngestion({ name: "test", fetchPayload: async () => payload }, repository);
    const failed = await runIngestion(
      { name: "down", fetchPayload: async () => { throw new Error("down"); } }, repository);
    expect(failed.status).toBe("FAILED");
    expect(repository.events.size).toBe(1);
  });
  it("surfaces provider warnings instead of a silent SUCCESS", async () => {
    const repository = new MemoryRepository();
    const provider = {
      name: "bls",
      fetchPayload: async () => ({
        ...payload, events: [],
        warnings: ["BLS schedule returned no upcoming releases in the next 30 days"]
      })
    };
    const result = await runIngestion(provider, repository);
    expect(result.status).toBe("SUCCESS");
    expect(result.message).toContain("warnings");
    expect(result.message).toContain("no upcoming releases");
    expect(repository.messages[0]).toContain("no upcoming releases");
  });

});

describe("parallel ingestion", () => {
  it("a hanging provider does not starve later providers (news regression)", async () => {
    const repository = new MemoryRepository();
    const hanging = {
      name: "hanging",
      fetchPayload: () => new Promise<never>(() => undefined)
    };
    const news = {
      name: "official-news",
      fetchPayload: async () => ({
        events: [], observations: [],
        news: [{
          externalUid: "fed:1", title: "Headline", summary: "Summary", body: null,
          sourceName: "Federal Reserve", sourceUrl: "https://www.federalreserve.gov/",
          imageUrl: null, currencies: ["USD" as const],
          publishedAt: "2026-12-26T00:00:00.000Z"
        }]
      })
    };
    // News must complete even though the first provider never returns;
    // runAllIngestion itself would wait for the 120s timeout, so race it.
    const all = runAllIngestion([hanging, news], repository, undefined, { allowUnguarded: true });
    const winner = await Promise.race([
      all.then(() => "all"),
      (async () => {
        for (let i = 0; i < 100 && repository.news.size === 0; i++) {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        return repository.news.size > 0 ? "news-stored" : "timeout";
      })()
    ]);
    expect(winner).toBe("news-stored");
    expect(repository.news.size).toBe(1);
  });
});

describe("ingestion lock", () => {
  const fakeClient = (locked: boolean) => {
    const queries: string[] = [];
    const releases: Array<boolean | undefined> = [];
    const client: IngestionLockClient = {
      query: async <T extends Record<string, unknown>>(text: string) => {
        queries.push(text);
        return { rows: [{ locked }] as unknown as T[] };
      },
      release: (destroy?: boolean) => { releases.push(destroy); }
    };
    return { client, queries, releases };
  };

  it("uses a transaction-scoped lock (safe in transaction pooler mode)", async () => {
    const { client, queries, releases } = fakeClient(true);
    const lock = await acquireIngestionLock(async () => client);
    expect(lock.locked).toBe(true);
    expect(queries[0]).toBe("begin");
    expect(queries[1]).toContain("pg_try_advisory_xact_lock");
    expect(queries.join(" ")).not.toContain("pg_try_advisory_lock(");
    await lock.release();
    expect(queries[queries.length - 1]).toBe("rollback");
    // Client destroyed so its pooler slot frees immediately.
    expect(releases).toEqual([true]);
  });

  it("rolls back and destroys the client when another instance holds the lock", async () => {
    const { client, queries, releases } = fakeClient(false);
    const lock = await acquireIngestionLock(async () => client);
    expect(lock.locked).toBe(false);
    expect(queries).toEqual([
      "begin",
      "select pg_try_advisory_xact_lock(727272) as locked",
      "rollback"
    ]);
    expect(releases).toEqual([true]);
  });

  it("skips every provider without fetching when the lock is held elsewhere", async () => {
    const repository = new MemoryRepository();
    let fetched = false;
    const provider = {
      name: "official-schedules",
      fetchPayload: async () => { fetched = true; return payload; }
    };
    const results = await runAllIngestion([provider], repository, undefined, {
      acquireLock: async () => ({ locked: false, release: async () => undefined })
    });
    expect(fetched).toBe(false);
    expect(results).toEqual([{
      provider: "official-schedules", status: "SKIPPED", recordsProcessed: 0,
      message: "Another instance is already ingesting"
    }]);
  });
});
