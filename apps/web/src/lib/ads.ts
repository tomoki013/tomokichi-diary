import { SITE_AD_EXPERIMENTS, TOP_AD_EXPERIMENT, adExperimentChannel } from "@tomokichi/contracts";
import { trackAdSlotRendered } from "./articleTracking";
import { measureReader } from "./readerMeasurement";

declare global {
  var adsbygoogle: Record<string, unknown>[] | undefined;
  var googlefc: { callbackQueue?: (() => void)[]; showRevocationMessage?: () => void } | undefined;
}

type Placement = "article_end" | "body_slot" | "top_slot";
const placementOf = (value: string | undefined): Placement =>
  value === "body_slot" || value === "top_slot" ? value : "article_end";

/** One ad slot: under the header (mobile test arm B), in the body or after the story. Google handles the site's published CMP message. */
export function mountArticleAd(
  slot: HTMLElement,
  doc: Document = document,
  browser: typeof globalThis = globalThis,
): void {
  if (
    !["tomokichidiary.com", "www.tomokichidiary.com"].includes(browser.location.hostname) ||
    !browser.IntersectionObserver ||
    slot.dataset["adMounted"]
  )
    return;
  const placement = placementOf(slot.dataset["placement"]);
  const assignment = doc.documentElement.dataset;
  // The slot under the header is in every page but shown only to arm B of the mobile test.
  if (
    placement === "top_slot" &&
    (assignment["adExperiment"] !== TOP_AD_EXPERIMENT || assignment["adVariant"] !== "B")
  )
    return;
  slot.dataset["adMounted"] = "1";
  const ad = slot.querySelector<HTMLElement>(".article-ad__unit");
  if (!ad?.dataset["adClient"] || !ad.dataset["adSlot"]) return;
  // Each arm's manual units carry its AdSense custom channel, so revenue is measured per arm.
  const channel = adExperimentChannel(assignment["adExperiment"], assignment["adVariant"]);
  const measure = (name: Parameters<typeof measureReader>[0]) => measureReader(name, 1, placement);
  measure("ad_eligible");
  let statusSent = false;
  let resultSent = false;
  const status = new browser.MutationObserver(() => {
    const value = ad.dataset["adStatus"];
    if (
      !resultSent &&
      (value === "filled" || value === "unfilled" || value === "unfill-optimized")
    ) {
      resultSent = true;
      trackAdSlotRendered(doc, placement, value);
    }
    if (!statusSent && (value === "filled" || value === "unfilled")) {
      statusSent = true;
      measure(value === "filled" ? "ad_filled" : "ad_unfilled");
      status.disconnect();
      updateView();
    }
  });
  status.observe(ad, { attributes: true, attributeFilter: ["data-ad-status"] });
  let halfVisible = false,
    viewSent = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const updateView = () => {
    if (timer) {
      browser.clearTimeout(timer);
      timer = undefined;
    }
    if (
      viewSent ||
      !halfVisible ||
      doc.visibilityState === "hidden" ||
      ad.dataset["adStatus"] !== "filled"
    )
      return;
    timer = browser.setTimeout(() => {
      viewSent = true;
      measure("ad_viewable_proxy");
      view.disconnect();
    }, 1000);
  };
  const view = new browser.IntersectionObserver(
    (entries) => {
      halfVisible = entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.5);
      updateView();
    },
    { threshold: [0, 0.5] },
  );
  view.observe(ad);
  doc.addEventListener("visibilitychange", updateView);
  browser.addEventListener("pagehide", () => {
    if (timer) browser.clearTimeout(timer);
  });
  let requested = false;
  const observer = new browser.IntersectionObserver(
    (entries) => {
      if (
        requested ||
        !entries.some((entry) => entry.isIntersecting) ||
        slot.getBoundingClientRect().width < 300 ||
        doc.visibilityState === "hidden"
      )
        return;
      if (placement === "body_slot") {
        const rect = slot.getBoundingClientRect();
        // Never place an inline unit in the initial viewport or next to interactive cards/images.
        const top = rect.top + browser.scrollY;
        const adjacent = [slot.previousElementSibling, slot.nextElementSibling];
        if (
          top < browser.innerHeight * 1.5 ||
          adjacent.some(
            (el) =>
              el?.matches(
                "figure, img, .gallery, .internal-link-card, .affiliate-block, .article-onward, .article-after",
              ) || el?.querySelector("img, .internal-link-card, .affiliate-block"),
          )
        )
          return;
      }
      requested = true;
      ad.classList.add("adsbygoogle");
      measure("ad_request");
      observer.disconnect();
      loadAdSense(
        doc,
        ad.dataset["adClient"]!,
        () => {
          browser.adsbygoogle ??= [];
          browser.adsbygoogle.push(channel ? { params: { google_ad_channel: channel } } : {});
        },
        () => {
          measure("ad_script_error");
          if (!resultSent) trackAdSlotRendered(doc, placement, "script_error");
        },
      );
    },
    { rootMargin: "200px 0px", threshold: 0 },
  );
  const observe = () => observer.observe(slot);
  if (doc.readyState === "complete") observe();
  else browser.addEventListener("load", observe, { once: true });

  slot.querySelector<HTMLAnchorElement>("[data-ad-privacy]")?.addEventListener("click", (event) => {
    const fc = browser.googlefc;
    if (!fc?.showRevocationMessage) return; // The cookie policy remains a usable fallback.
    event.preventDefault();
    fc.callbackQueue ??= [];
    fc.callbackQueue.push(() => fc.showRevocationMessage?.());
  });
}

/**
 * In a test both arms load the library at the same time, and so does every
 * page that shows the anchor. Each manual unit still waits until approached.
 */
export function mountArticleAds(
  doc: Document = document,
  browser: typeof globalThis = globalThis,
): void {
  if (!["tomokichidiary.com", "www.tomokichidiary.com"].includes(browser.location.hostname)) return;
  const slots = [...doc.querySelectorAll<HTMLElement>("[data-article-ad]")];
  const client = slots[0]?.querySelector<HTMLElement>(".article-ad__unit")?.dataset["adClient"];
  const root = doc.documentElement.dataset;
  const tested = SITE_AD_EXPERIMENTS.some((id) => id === root["adExperiment"]);
  if (client && (tested || root["adAnchor"] === "1")) {
    const load = () => {
      if (root["adAnchor"] === "1") {
        observeAnchorResult(doc, browser);
        reserveAnchorSpace(doc, browser);
      }
      loadAdSense(doc, client);
    };
    if (doc.readyState === "complete") load();
    else browser.addEventListener("load", load, { once: true });
  }
  for (const slot of slots) mountArticleAd(slot, doc, browser);
}

const ANCHOR_SELECTOR =
  'ins.adsbygoogle[data-anchor-status], ins.adsbygoogle[data-ad-format="anchor"]';

const anchorSpaces = new WeakSet<Document>();
/**
 * Buttons fixed to the bottom corner (the contents button, the series
 * player's return) sit above the anchor instead of under it. The space is how
 * much of the screen's bottom the shown anchor covers, so it shrinks to the
 * tab when the reader collapses it and to 0 when they close it.
 */
function reserveAnchorSpace(doc: Document, browser: typeof globalThis): void {
  if (
    anchorSpaces.has(doc) ||
    !browser.MutationObserver ||
    !browser.requestAnimationFrame ||
    !doc.body
  )
    return;
  anchorSpaces.add(doc);
  let frame = 0;
  const measure = () => {
    frame = 0;
    let space = 0;
    for (const anchor of doc.querySelectorAll<HTMLElement>(ANCHOR_SELECTOR)) {
      const status = anchor.dataset["adStatus"];
      if (
        anchor.dataset["anchorStatus"] === "dismissed" ||
        status === "unfilled" ||
        status === "unfill-optimized"
      )
        continue;
      const rect = anchor.getBoundingClientRect();
      if (rect.height > 0) space = Math.max(space, browser.innerHeight - rect.top);
    }
    doc.documentElement.style.setProperty(
      "--ad-anchor-space",
      `${Math.max(0, Math.round(space))}px`,
    );
  };
  const schedule = () => {
    if (!frame) frame = browser.requestAnimationFrame(measure);
  };
  new browser.MutationObserver(schedule).observe(doc.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["style", "data-ad-status", "data-anchor-status", "data-anchor-shown"],
  });
  browser.addEventListener("resize", schedule, { passive: true });
  // Collapsing slides the anchor down; measure where it ends up.
  doc.addEventListener("transitionend", schedule, true);
  schedule();
}

const anchorObservers = new WeakSet<Document>();
function observeAnchorResult(doc: Document, browser: typeof globalThis): void {
  if (anchorObservers.has(doc) || !browser.MutationObserver || !doc.body) return;
  anchorObservers.add(doc);
  const selector = ANCHOR_SELECTOR;
  let resultSent = false;
  let dismissedSent = false;
  // The fill result once, then the reader closing a shown anchor once (Google
  // sets data-anchor-status="dismissed"). The close is an interaction, so it
  // explains part of the INP samples the B arm records.
  const check = () => {
    for (const anchor of doc.querySelectorAll<HTMLElement>(selector)) {
      const value = anchor.dataset["adStatus"];
      if (
        !resultSent &&
        (value === "filled" || value === "unfilled" || value === "unfill-optimized")
      ) {
        resultSent = true;
        trackAdSlotRendered(doc, "anchor", value);
      }
      if (!dismissedSent && value === "filled" && anchor.dataset["anchorStatus"] === "dismissed") {
        dismissedSent = true;
        measureReader("ad_anchor_dismissed", 1, "anchor");
      }
    }
    if (dismissedSent || (resultSent && !doc.querySelector(`${selector}[data-ad-status="filled"]`)))
      observer.disconnect();
  };
  const observer = new browser.MutationObserver(check);
  observer.observe(doc.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-ad-status", "data-anchor-status"],
  });
  check();
}

const loaders = new WeakMap<
  Document,
  { status: "loading" | "loaded" | "failed"; ready: (() => void)[]; errors: (() => void)[] }
>();
function loadAdSense(doc: Document, client: string, ready?: () => void, error?: () => void): void {
  const existing = loaders.get(doc);
  if (existing) {
    if (existing.status === "loaded") ready?.();
    else if (existing.status === "failed") error?.();
    else {
      if (ready) existing.ready.push(ready);
      if (error) existing.errors.push(error);
    }
    return;
  }
  const state = {
    status: "loading" as "loading" | "loaded" | "failed",
    ready: ready ? [ready] : [],
    errors: error ? [error] : [],
  };
  loaders.set(doc, state);
  const script = doc.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  // Google's documented opt-in to a regular, dismissible bottom anchor:
  // every mobile reader, and arm B of the desktop/tablet test. The account's
  // Auto ads stay off, so no other page or arm gets an anchor.
  if (doc.documentElement.dataset["adAnchor"] === "1")
    script.dataset["overlays"] = "collapsed-bottom";
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`;
  script.addEventListener(
    "load",
    () => {
      state.status = "loaded";
      for (const fn of state.ready) fn();
      state.ready = [];
      state.errors = [];
    },
    { once: true },
  );
  script.addEventListener(
    "error",
    () => {
      state.status = "failed";
      for (const fn of state.errors) fn();
      state.ready = [];
      state.errors = [];
    },
    { once: true },
  );
  doc.head.append(script);
}
