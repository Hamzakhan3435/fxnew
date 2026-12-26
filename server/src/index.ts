import { buildApp, cache, providers, repository, startScheduler } from "./app.js";
import { config } from "./config.js";
import { runAllIngestion } from "./ingestion.js";

async function main(): Promise<void> {
  const app = await buildApp();
  // Ingest real official data on boot; failures log and stale data keeps serving.
  const results = await runAllIngestion(providers, repository, cache);
  for (const result of results) {
    app.log.info(`Initial ingestion ${result.provider}: ${result.status} (${result.recordsProcessed} records)`);
  }
  startScheduler((message) => app.log.info(message));
  await app.listen({ port: config.PORT, host: config.HOST });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
