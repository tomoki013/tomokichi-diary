import { describe, expect, it } from "vitest";
import { assertReadOnly } from "../cf-db.js";

const check = (sql: string) => () => assertReadOnly({ sql, params: [] });

describe("assertReadOnly", () => {
  it("lets a single SELECT through", () => {
    expect(check("SELECT * FROM articles WHERE id = ?")).not.toThrow();
    expect(check("\n  select 1;\n")).not.toThrow();
  });

  it("refuses a write, alone or behind a SELECT", () => {
    for (const sql of [
      "UPDATE site_publication SET error = NULL",
      "DELETE FROM articles",
      "WITH x AS (SELECT 1) DELETE FROM articles",
      "SELECT 1; DELETE FROM articles",
    ])
      expect(check(sql), sql).toThrow("Only a single SELECT");
  });
});
