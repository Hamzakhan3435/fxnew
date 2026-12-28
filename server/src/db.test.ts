import { describe, expect, it } from "vitest";
import { isReadQuery, isTransientDbError, retryTransient } from "./db.js";

const pgError = (code: string) => Object.assign(new Error(`pg ${code}`), { code });

describe("transient database error detection", () => {
  it("treats pooler saturation and dropped connections as transient", () => {
    expect(isTransientDbError(pgError("XX000"))).toBe(true);
    expect(isTransientDbError(pgError("53300"))).toBe(true);
    expect(isTransientDbError(pgError("57P03"))).toBe(true);
    expect(isTransientDbError(pgError("ECONNRESET"))).toBe(true);
    expect(isTransientDbError(new Error("Connection terminated unexpectedly"))).toBe(true);
  });

  it("never retries permanent errors", () => {
    expect(isTransientDbError(pgError("28P01"))).toBe(false); // bad password
    expect(isTransientDbError(pgError("42P01"))).toBe(false); // missing table
    expect(isTransientDbError(pgError("23505"))).toBe(false); // unique violation
    expect(isTransientDbError(new Error("syntax error"))).toBe(false);
  });
});

describe("read-query detection", () => {
  it("accepts plain selects and read CTEs only", () => {
    expect(isReadQuery("select 1")).toBe(true);
    expect(isReadQuery("  SELECT * FROM public.events")).toBe(true);
    expect(isReadQuery("with recent as (select 1) select * from recent")).toBe(true);
    expect(isReadQuery("insert into public.events values (1)")).toBe(false);
    expect(isReadQuery("update public.events set actual = 1")).toBe(false);
    expect(isReadQuery("with x as (delete from public.events returning id) select * from x")).toBe(false);
  });
});

describe("retryTransient", () => {
  it("rides out transient failures and returns the eventual result", async () => {
    let calls = 0;
    const result = await retryTransient(async () => {
      calls++;
      if (calls < 3) throw pgError("XX000");
      return "rows";
    }, 3, [1, 1]);
    expect(result).toBe("rows");
    expect(calls).toBe(3);
  });

  it("fails fast on permanent errors and gives up after the attempt budget", async () => {
    let permanentCalls = 0;
    await expect(retryTransient(async () => {
      permanentCalls++;
      throw pgError("28P01");
    }, 3, [1, 1])).rejects.toThrow("pg 28P01");
    expect(permanentCalls).toBe(1);

    let transientCalls = 0;
    await expect(retryTransient(async () => {
      transientCalls++;
      throw pgError("XX000");
    }, 3, [1, 1])).rejects.toThrow("pg XX000");
    expect(transientCalls).toBe(3);
  });
});
