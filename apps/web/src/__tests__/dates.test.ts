import { expect, it } from "vitest";
import { japanDay } from "../lib/dates";

it("dates an early-morning post by the day it was in Japan", () => {
  expect(japanDay("2026-12-24T14:59:59.000Z")).toBe("2026-12-24");
  expect(japanDay("2026-12-24T15:00:00.000Z")).toBe("2026-12-25");
});
