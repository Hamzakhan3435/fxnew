import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

describe("public runtime config", () => {
  it("exposes only public Supabase values, never server secrets", async () => {
    const app = await buildApp();
    const json = await app.inject({ method: "GET", url: "/api/v1/public-config" });
    expect(json.statusCode).toBe(200);
    const body = JSON.parse(json.body) as { data: Record<string, unknown> };
    expect(Object.keys(body.data).sort()).toEqual([
      "adNetwork", "adsEnabled", "adsenseClientId", "adsenseSlots",
      "adsterraNativeContainer", "adsterraZones", "supabaseAnonKey", "supabaseUrl"
    ]);
    // Ads are off by default and no zone codes are bundled.
    expect(body.data.adsEnabled).toBe(false);
    expect(body.data.adNetwork).toBe("adsense");
    expect(Object.values(body.data.adsterraZones as Record<string, unknown>))
      .toEqual([null, null, null, null, null]);
    const js = await app.inject({ method: "GET", url: "/config.js" });
    expect(js.statusCode).toBe(200);
    expect(js.body).toContain("window.__MERIDIAN_CONFIG__");
    for (const text of [json.body, js.body]) {
      expect(text).not.toContain("service");
      expect(text).not.toContain("postgres://");
      expect(text).not.toContain("CLOUDINARY");
    }
    await app.close();
  });
});

describe("traffic autopilot endpoints", () => {
  it("serves robots.txt with an absolute sitemap URL", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/robots.txt" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Sitemap: http");
    expect(res.body).toContain("/sitemap.xml");
    await app.close();
  });

  it("serves an RSS feed shell even when the database is unavailable", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/feed.xml" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/rss+xml");
    expect(res.body).toContain("<rss");
    expect(res.body).toContain("Meridian FX");
    await app.close();
  });

  it("serves a sitemap with lastmod for daily sections", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/sitemap.xml" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("/signals</loc><lastmod>");
    expect(res.body).toContain("/news</loc><lastmod>");
    expect(res.body).toContain("/learn</loc>");
    expect(res.body).toContain("<changefreq>daily</changefreq>");
    await app.close();
  });
});
