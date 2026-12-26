// Vercel serverless entry: runs the same Fastify app as the Docker/Render
// deployment. The React client is served as static files from client/dist;
// /api/* and /sitemap.xml are rewritten here (see vercel.json).
// Scheduled ingestion runs through Vercel Cron -> /api/v1/cron/ingest.
import { buildApp } from "../server/dist/app.js";

let appPromise;
function getApp() {
  if (!appPromise) {
    appPromise = buildApp().then(async (app) => {
      await app.ready();
      return app;
    });
  }
  return appPromise;
}

export default async function handler(req, res) {
  const app = await getApp();
  app.server.emit("request", req, res);
}
