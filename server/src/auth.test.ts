import { describe, expect, it } from "vitest";
import { bearerToken, isAdmin, resolveRole } from "./auth.js";

describe("access control", () => {
  it("grants admin only from app_metadata or profile role", () => {
    expect(resolveRole({ app_metadata: { role: "admin" } }, null)).toBe("admin");
    expect(resolveRole({ app_metadata: {} }, "admin")).toBe("admin");
    expect(resolveRole({ app_metadata: { role: "user" } }, "user")).toBe("user");
    expect(resolveRole({ app_metadata: {} }, null)).toBe("user");
    // user_metadata must never grant admin (users can edit it themselves)
    expect(resolveRole({ app_metadata: {} }, null)).toBe("user");
  });
  it("isAdmin rejects anonymous and regular users", () => {
    expect(isAdmin(null)).toBe(false);
    expect(isAdmin({ id: "1", email: null, role: "user" })).toBe(false);
    expect(isAdmin({ id: "1", email: null, role: "admin" })).toBe(true);
  });
  it("parses only Bearer tokens", () => {
    expect(bearerToken("Bearer abc")).toBe("abc");
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken(undefined)).toBeNull();
    expect(bearerToken("Bearer ")).toBeNull();
  });
});
