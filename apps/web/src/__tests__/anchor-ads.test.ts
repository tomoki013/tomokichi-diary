import { describe, expect, it, vi } from "vitest";
import {
  AD_EXPERIMENT_CHANNELS,
  ANCHOR_AD_EXPERIMENT,
  TOP_AD_EXPERIMENT,
} from "@tomokichi/contracts";
import { mountArticleAds } from "../lib/ads";

function page(
  variant?: "A" | "B",
  hostname = "tomokichidiary.com",
  setup: { root?: Record<string, string>; placement?: string } = {},
) {
  const unit = {
    dataset: { adClient: "ca-pub-example", adSlot: "123" },
    classList: { add: vi.fn() },
  };
  const slot = {
    dataset: { placement: setup.placement ?? "article_end" } as Record<string, string>,
    querySelector: (selector: string) => (selector === ".article-ad__unit" ? unit : null),
    getBoundingClientRect: () => ({ width: 400 }),
  };
  const script = Object.assign(new EventTarget(), { dataset: {} as Record<string, string> });
  const append = vi.fn();
  let approach: (() => void) | undefined;
  const browser = {
    location: { hostname },
    adsbygoogle: [],
    addEventListener: vi.fn(),
    MutationObserver: class {
      observe() {}
    },
    IntersectionObserver: class {
      constructor(
        callback: (entries: { isIntersecting: boolean }[]) => void,
        options: IntersectionObserverInit,
      ) {
        if (options.rootMargin) approach = () => callback([{ isIntersecting: true }]);
      }
      observe() {}
      disconnect() {}
    },
  };
  const doc = {
    readyState: "complete",
    visibilityState: "visible",
    documentElement: {
      dataset:
        setup.root ??
        (variant
          ? {
              adExperiment: ANCHOR_AD_EXPERIMENT,
              adVariant: variant,
              ...(variant === "B" ? { adAnchor: "1" } : {}),
            }
          : {}),
    },
    addEventListener: vi.fn(),
    querySelectorAll: () => [slot],
    createElement: () => script,
    head: { append },
  };
  const mount = () =>
    mountArticleAds(doc as unknown as Document, browser as unknown as typeof globalThis);
  return { mount, append, script, browser, slot, approach: () => approach?.() };
}

describe("anchor ad delivery", () => {
  it.each(["A", "B"] as const)(
    "preloads one script in %s and requests the shared unit only when reached",
    (arm) => {
      const p = page(arm);
      p.mount();
      p.mount();
      expect(p.append).toHaveBeenCalledTimes(1);
      expect(p.script.dataset["overlays"]).toBe(arm === "B" ? "collapsed-bottom" : undefined);
      p.script.dispatchEvent(new Event("load"));
      expect(p.browser.adsbygoogle).toEqual([]);
      p.approach();
      p.approach();
      expect(p.browser.adsbygoogle).toEqual([
        { params: { google_ad_channel: AD_EXPERIMENT_CHANNELS[ANCHOR_AD_EXPERIMENT][arm] } },
      ]);
      expect(p.append).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps normal delivery lazy when stopped and never loads on previews", () => {
    const stopped = page();
    stopped.mount();
    expect(stopped.append).not.toHaveBeenCalled();
    stopped.approach();
    expect(stopped.append).toHaveBeenCalledTimes(1);
    expect(stopped.script.dataset["overlays"]).toBeUndefined();
    const preview = page("B", "localhost");
    preview.mount();
    preview.approach();
    expect(preview.append).not.toHaveBeenCalled();
  });

  it("shows the anchor to every mobile reader in both arms of the top-ad test", () => {
    for (const arm of ["A", "B"]) {
      const p = page(undefined, "tomokichidiary.com", {
        root: { adExperiment: TOP_AD_EXPERIMENT, adVariant: arm, adAnchor: "1" },
      });
      p.mount();
      expect(p.append).toHaveBeenCalledTimes(1);
      expect(p.script.dataset["overlays"]).toBe("collapsed-bottom");
    }
    const anchorOnly = page(undefined, "tomokichidiary.com", { root: { adAnchor: "1" } });
    anchorOnly.mount();
    expect(anchorOnly.script.dataset["overlays"]).toBe("collapsed-bottom");
  });

  it("requests the slot under the header only for arm B of the top-ad test", () => {
    const shown = page(undefined, "tomokichidiary.com", {
      placement: "top_slot",
      root: { adExperiment: TOP_AD_EXPERIMENT, adVariant: "B", adAnchor: "1" },
    });
    shown.mount();
    shown.script.dispatchEvent(new Event("load"));
    shown.approach();
    expect(shown.browser.adsbygoogle).toEqual([
      { params: { google_ad_channel: AD_EXPERIMENT_CHANNELS[TOP_AD_EXPERIMENT].B } },
    ]);
    for (const root of [
      { adExperiment: TOP_AD_EXPERIMENT, adVariant: "A", adAnchor: "1" },
      { adExperiment: ANCHOR_AD_EXPERIMENT, adVariant: "B", adAnchor: "1" },
      {},
    ]) {
      const hidden = page(undefined, "tomokichidiary.com", { placement: "top_slot", root });
      hidden.mount();
      hidden.script.dispatchEvent(new Event("load"));
      hidden.approach();
      expect(hidden.browser.adsbygoogle).toEqual([]);
      expect(hidden.slot.dataset["adMounted"]).toBeUndefined();
    }
  });
});
