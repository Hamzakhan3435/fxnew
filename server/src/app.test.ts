import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

describe("public runtime config", () => {
  it("exposes only public Supabase values, never server secrets", async () => {
    const app = await buildApp();
    const json = await app.inject({ method: "GET", url: "/api/v1/public-config" });
    expect(json.statusCode).toBe(200);
    const body = JSON.parse(json.body) as { data: Record<string, unknown> };
    expect(Object.keys(body.data).sort()).toEqual([
      "adsEnabled", "adsenseClientId", "adsenseSlots", "supabaseAnonKey", "supabaseUrl"
    ]);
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
