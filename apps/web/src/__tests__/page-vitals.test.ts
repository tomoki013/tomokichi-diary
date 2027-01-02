import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Report = (metric: { name: string; value: number }) => void;
const reports: Record<string, Report> = {};
vi.mock("web-vitals", () => ({
  onCLS: (report: Report) => (reports["CLS"] = report),
  onINP: (report: Report) => (reports["INP"] = report),
  onLCP: (report: Report) => (reports["LCP"] = report),
}));
const trackSemanticEvent = vi.fn();
vi.mock("../lib/analytics", () => ({ trackSemanticEvent }));
const { mountPageVitals } = await import("../lib/pageVitals");

function page(type: string | undefined, hostname = "tomokichidiary.com") {
  vi.stubGlobal("location", { hostname });
  vi.stubGlobal("document", {
    querySelector: () => (type === undefined ? null : { dataset: { pageVitals: type } }),
  });
}

beforeEach(() => {
  trackSemanticEvent.mockClear();
  for (const name of Object.keys(reports)) delete reports[name];
});
afterEach(() => vi.unstubAllGlobals());

describe("mountPageVitals", () => {
  // The analytics platform drops anything that is not exactly this shape.
  it("sends the unrounded value under the page layout, without article or test fields", async () => {
    page("home");
    mountPageVitals();
    await vi.waitFor(() => expect(Object.keys(reports).toSorted()).toEqual(["CLS", "INP", "LCP"]));
    reports["LCP"]?.({ name: "LCP", value: 1234.5678 });
    expect(trackSemanticEvent.mock.calls).toEqual([
      [
        {
          name: "diary_measurement",
          measurement_version: "reader-v1",
          layout_version: "page-v1",
          page_type: "home",
          measurement: "web_vital",
          value: 1234.5678,
          placement: "none",
          vital: "LCP",
        },
      ],
    ]);
  });

  it.each([
    ["another host", "list", "localhost"],
    ["an unknown type", "gallery", "tomokichidiary.com"],
    ["a page without the mark", undefined, "tomokichidiary.com"],
  ])("watches nothing on %s", async (_name, type, hostname) => {
    page(type, hostname);
    mountPageVitals();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reports).toEqual({});
  });
});
