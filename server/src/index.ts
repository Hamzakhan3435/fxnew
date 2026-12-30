import { buildApp } from "./app.js";
import { config } from "./config.js";

async function main(): Promise<void> {
  const app = await buildApp();
  // Listen only — deliberately NO boot ingestion and NO in-container
  // scheduler. Every deploy/request burst spawns fresh container
  // instances; when each one queried ingestion status on boot and ran
  // an hourly scheduler, they collectively saturated Supabase's small
  // session pooler (EMAXCONNSESSION / XX000, health 503 and visitor
  // pages erroring after deploys, live 2026-12-30). Ingestion runs via
  // the daily Vercel Cron (/api/v1/cron/ingest) and the admin panel's
  // Refresh button, both single-flighted by the ingestion lock.
  await app.listen({ port: config.PORT, host: config.HOST });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
