import { expect, it } from "vitest";
import { operatorAccess } from "../hosts";

const access = (url: string) => operatorAccess(new URL(url));

it("gives each operator host its own access and no other host any", () => {
  expect(access("https://operator.tomokichidiary.com/mcp")).toBe("write");
  expect(access("https://operator-reports.tomokichidiary.com/mcp")).toBe("reports");
  expect(access("https://operator-read.tomokichidiary.com/mcp")).toBe("read");
  for (const url of [
    "https://mcp.tomokichidiary.com/operator/mcp",
    "http://operator.tomokichidiary.com/mcp",
    "https://operator.tomokichidiary.com.example/mcp",
    "https://tomokichi-diary-mcp.tomoki-ttttt.workers.dev/mcp",
  ])
    expect(access(url)).toBeUndefined();
});
