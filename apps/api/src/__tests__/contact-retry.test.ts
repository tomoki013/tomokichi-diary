import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
vi.mock("../context.js", () => ({
  createContext: () => ({ logger: { error: () => {} } }),
}));
const retry = vi.hoisted(() => vi.fn());
vi.mock("@tomokichi/application", () => ({ retryContacts: retry }));

import { ContactRetry } from "../contact-retry.js";
import type { Env } from "../env.js";

let alarm: number | null;

function instance() {
  const storage = {
    getAlarm: async () => alarm,
    setAlarm: async (at: number) => {
      alarm = at;
    },
  };
  return new ContactRetry({ storage } as unknown as DurableObjectState, {} as Env);
}

beforeEach(() => {
  alarm = null;
  vi.useFakeTimers({ now: 1_000_000 });
});

describe("ContactRetry", () => {
  it("wakes within a minute, without putting off an earlier run", async () => {
    await instance().wake();
    expect(alarm).toBe(1_060_000);
    vi.setSystemTime(1_030_000);
    await instance().wake();
    expect(alarm).toBe(1_060_000);
  });

  it("goes back to sleep when nothing is left", async () => {
    retry.mockResolvedValueOnce(null);
    await instance().alarm();
    expect(alarm).toBeNull();
  });

  it("runs again after the wait it was given, or sooner if a message came in", async () => {
    retry.mockResolvedValueOnce(1_800_000);
    await instance().alarm();
    expect(alarm).toBe(2_800_000);
    await instance().wake();
    expect(alarm).toBe(1_060_000);
  });

  it("keeps trying when a run throws", async () => {
    retry.mockRejectedValueOnce(new Error("D1 is down"));
    await instance().alarm();
    expect(alarm).toBe(1_300_000);
  });
});
