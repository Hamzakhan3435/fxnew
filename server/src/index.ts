import { buildApp, cache, providers, repository, startScheduler } from "./app.js";
import { config } from "./config.js";
import { ingestionStatus, runAllIngestion, shouldRunBootIngestion } from "./ingestion.js";

async function main(): Promise<void> {
  const app = await buildApp();
  // Listen first so the container binds its port immediately; ingestion of
  // real official data then runs in the background (failures log and stale
  // data keeps serving). Previously boot ingestion was awaited before
  // listen, so a slow provider could keep the port closed for minutes and
  // a restart mid-run replayed the same partial ingestion forever.
  await app.listen({ port: config.PORT, host: config.HOST });
  startScheduler((message) => app.log.info(message));
  // Boot ingestion only when data is stale: every deploy spawns fresh
  // instances, and unconditional boot ingestion made them all compete for
  // the small Supabase session pooler at once (health 503 after deploys).
  // If the status check fails the database is already busy, so skip —
  // daily cron, the hourly scheduler and admin Refresh still cover it.
  const status = await ingestionStatus(providers.map((p) => p.name)).catch(() => null);
  if (!shouldRunBootIngestion(status)) {
    app.log.info("Boot ingestion skipped: stored official data is fresh (or database busy)");
    return;
  }
  void runAllIngestion(providers, repository, cache)
    .then((results) => {
      for (const result of results) {
        app.log.info(`Initial ingestion ${result.provider}: ${result.status} (${result.recordsProcessed} records)`);
      }
    })
    .catch((error: unknown) => app.log.error(error, "Initial ingestion failed"));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
