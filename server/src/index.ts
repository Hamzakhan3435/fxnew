import { buildApp, cache, providers, repository, startScheduler } from "./app.js";
import { config } from "./config.js";
import { runAllIngestion } from "./ingestion.js";

async function main(): Promise<void> {
  const app = await buildApp();
  // Listen first so the container binds its port immediately; ingestion of
  // real official data then runs in the background (failures log and stale
  // data keeps serving). Previously boot ingestion was awaited before
  // listen, so a slow provider could keep the port closed for minutes and
  // a restart mid-run replayed the same partial ingestion forever.
  await app.listen({ port: config.PORT, host: config.HOST });
  startScheduler((message) => app.log.info(message));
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
