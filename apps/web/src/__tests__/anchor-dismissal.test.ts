import { beforeEach, describe, expect, it, vi } from "vitest";
import { ANCHOR_AD_EXPERIMENT } from "@tomokichi/contracts";

const measureReader = vi.fn();
const trackAdSlotRendered = vi.fn();
vi.mock("../lib/readerMeasurement", () => ({ measureReader }));
vi.mock("../lib/articleTracking", () => ({ trackAdSlotRendered }));
const { mountArticleAds } = await import("../lib/ads");

/** The B arm with Google's anchor unit, whose attributes the test changes */
function page() {
  const anchor = { dataset: {} as Record<string, string> };
  const callbacks: (() => void)[] = [];
  const disconnect = vi.fn();
  const unit = { dataset: { adClient: "ca-pub-example", adSlot: "123" }, classList: { add() {} } };
  const slot = {
    // Already mounted, so only the anchor observer runs here.
    dataset: { placement: "article_end", adMounted: "1" },
    querySelector: (selector: string) => (selector === ".article-ad__unit" ? unit : null),
    getBoundingClientRect: () => ({ width: 400 }),
  };
  const doc = {
    readyState: "complete",
    visibilityState: "visible",
    body: {},
    documentElement: {
      dataset: { adExperiment: ANCHOR_AD_EXPERIMENT, adVariant: "B", adAnchor: "1" },
    },
    addEventListener() {},
    querySelectorAll: (selector: string) => (selector === "[data-article-ad]" ? [slot] : [anchor]),
    querySelector: (selector: string) =>
      selector.includes('[data-ad-status="filled"]') && anchor.dataset["adStatus"] === "filled"
        ? anchor
        : null,
    createElement: () => Object.assign(new EventTarget(), { dataset: {} }),
    head: { append() {} },
  };
  const browser = {
    location: { hostname: "tomokichidiary.com" },
    addEventListener() {},
    MutationObserver: class {
      constructor(callback: () => void) {
        callbacks.push(callback);
      }
      observe() {}
      disconnect = disconnect;
    },
    IntersectionObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  mountArticleAds(doc as unknown as Document, browser as unknown as typeof globalThis);
  const set = (values: Record<string, string>) => {
    Object.assign(anchor.dataset, values);
    for (const callback of callbacks) callback();
  };
  return { set, disconnect };
}

describe("anchor dismissal", () => {
  beforeEach(() => {
    measureReader.mockClear();
    trackAdSlotRendered.mockClear();
  });

  it("records the fill result once and a close of a shown anchor once", () => {
    const p = page();
    p.set({ adStatus: "filled", anchorStatus: "displayed" });
    p.set({ adStatus: "filled", anchorStatus: "displayed" });
    expect(trackAdSlotRendered).toHaveBeenCalledTimes(1);
    expect(measureReader).not.toHaveBeenCalled();
    expect(p.disconnect).not.toHaveBeenCalled();
    p.set({ anchorStatus: "dismissed" });
    p.set({ anchorStatus: "dismissed" });
    expect(measureReader).toHaveBeenCalledTimes(1);
    expect(measureReader).toHaveBeenCalledWith("ad_anchor_dismissed", 1, "anchor");
    expect(p.disconnect).toHaveBeenCalled();
  });

  it("stops watching an anchor that was never filled", () => {
    const p = page();
    p.set({ adStatus: "unfilled" });
    expect(trackAdSlotRendered).toHaveBeenCalledWith(expect.anything(), "anchor", "unfilled");
    expect(p.disconnect).toHaveBeenCalled();
    expect(measureReader).not.toHaveBeenCalled();
  });
});
