// Vercel serverless entry: runs the same Fastify app as the Docker/Render
// deployment. The React client is served as static files from client/dist;
// /api/* and /sitemap.xml are rewritten here (see vercel.json).
// Scheduled ingestion runs through Vercel Cron -> /api/v1/cron/ingest.
let appPromise;
function getApp() {
  if (!appPromise) {
    appPromise = import("../server/dist/app.js")
      .then(({ buildApp }) => buildApp())
      .then(async (app) => {
        await app.ready();
        return app;
      });
  }
  return appPromise;
}

export default async function handler(req, res) {
  try {
    const app = await getApp();
    app.server.emit("request", req, res);
  } catch (error) {
    // Surface the startup error message (never env values) so deployment
    // problems are diagnosable from the response instead of a blank 500.
    console.error("API startup failed:", error);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({
      error: { code: "STARTUP_ERROR", message: String(error?.message ?? error).slice(0, 500) }
    }));
  }
}
