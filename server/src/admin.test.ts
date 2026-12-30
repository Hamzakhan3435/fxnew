import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { sanitizeMessage, toCsv } from "./admin.js";

describe("admin API authorization", () => {
  it("refuses every admin endpoint without a token", async () => {
    const app = await buildApp();
    const gets = [
      "/api/v1/admin/overview", "/api/v1/admin/ingestion", "/api/v1/admin/events",
      "/api/v1/admin/events/export.csv", "/api/v1/admin/news", "/api/v1/admin/news/export",
      "/api/v1/admin/indicators", "/api/v1/admin/users", "/api/v1/admin/system"
    ];
    for (const url of gets) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(401);
      expect(res.body).not.toContain("postgres://");
    }
    const posts: Array<[string, string, object]> = [
      ["POST", "/api/v1/admin/events/bulk-delete", { ids: ["00000000-0000-4000-8000-000000000000"] }],
      ["POST", "/api/v1/admin/news/bulk-delete", { ids: ["00000000-0000-4000-8000-000000000000"] }],
      ["POST", "/api/v1/admin/indicators", {}],
      ["PUT", "/api/v1/admin/indicators/us-cpi-mm", {}],
      ["DELETE", "/api/v1/admin/indicators/us-cpi-mm", {}],
      ["PUT", "/api/v1/admin/users/00000000-0000-4000-8000-000000000000/role", { role: "admin" }]
    ];
    for (const [method, url, payload] of posts) {
      const res = await app.inject({ method: method as "POST", url, payload });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
    await app.close();
  });
});

describe("admin helpers", () => {
  it("sanitizes provider error messages", () => {
    const dirty = "connect postgres://user:secretpass@host/db?api_key=abc123 failed "
      + "token=xyz https://example.com/feed?token=shhh " + "A".repeat(60);
    const clean = sanitizeMessage(dirty);
    expect(clean).not.toContain("secretpass");
    expect(clean).not.toContain("abc123");
    expect(clean).not.toContain("shhh");
    expect(clean).not.toContain("A".repeat(60));
    expect(sanitizeMessage(null)).toBe("");
    expect(sanitizeMessage("word ".repeat(200))).toHaveLength(300);
  });

  it("builds CSV with quoting and formula-injection guard", () => {
    const csv = toCsv(["title", "value"], [
      ['Hello, "world"', 1],
      ["=SUM(A1:A2)", null],
      ["plain", "—"]
    ]);
    expect(csv).toContain('"Hello, ""world""",1');
    expect(csv).toContain("'=SUM(A1:A2),");
    expect(csv.endsWith("\n")).toBe(true);
  });
});
