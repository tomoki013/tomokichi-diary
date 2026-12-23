import { describe, expect, it } from "vitest";
import { LEGACY_AFFILIATE_PROVIDERS, renderArticleMarkdown } from "@tomokichi/contracts";
import type { ArticleMonetization } from "@tomokichi/contracts";
import {
  approvedInlineAffiliateUrls,
  markersToPlaceholders,
  affiliatePreviewHtml,
  withAdMocks,
  type AdPreview,
} from "./ad-preview";

const end = {
  key: "article-end",
  kind: "adsense",
  position: "article_end",
  status: "ready",
  adUnit: "7152502134",
  offerId: null,
} as const;
const config = (patch: Partial<ArticleMonetization> = {}): ArticleMonetization => ({
  mode: "hybrid",
  adsEnabled: true,
  experimentId: null,
  placements: [
    end,
    { ...end, key: "body-ad", position: "marker" },
    { ...end, key: "slot-a", kind: "affiliate", position: "marker", offerId: "o1" },
    { ...end, key: "old", position: "marker", status: "paused" },
  ],
  updatedAt: null,
  ...patch,
});
const providers = LEGACY_AFFILIATE_PROVIDERS.map((p) => ({ ...p, status: "active" as const }));
const preview = (patch: Partial<AdPreview> = {}): AdPreview => ({
  config: config(),
  offers: [
    {
      id: "o1",
      name: "Trip",
      heading: "Trip.comで比較する",
      description: "案件の紹介文",
      format: "booking_card",
      provider: "Trip.com",
      url: "https://www.trip.com/t/x",
      status: "ready",
      publicationApproved: true,
    },
  ],
  providers,
  siteAdsEnabled: true,
  legacyKeys: [],
  ...patch,
});
const render = (body: string, p: AdPreview | null) =>
  withAdMocks(renderArticleMarkdown(markersToPlaceholders(body)), p);
const body =
  "本文。\n\n{{monetization:body-ad}}\n\n続き。\n\n{{monetization:slot-a}}\n\n{{monetization:old}}\n";

describe("withAdMocks", () => {
  it("escapes offer text", () => {
    const html = render(
      body,
      preview({
        offers: [
          {
            id: "o1",
            name: "x",
            heading: "<b>x</b>",
            description: "",
            format: "booking_card",
            provider: "P",
            url: null,
            status: "ready",
            publicationApproved: true,
          },
        ],
      }),
    );
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});

describe("approvedInlineAffiliateUrls", () => {
  it("lists the offers readers get as inline links, as the page decides them", () => {
    expect(approvedInlineAffiliateUrls(preview())).toEqual(["https://www.trip.com/t/x"]);
    expect(approvedInlineAffiliateUrls(null)).toEqual([]);
    const paused = preview({
      config: config({
        placements: [
          {
            ...end,
            key: "slot-a",
            kind: "affiliate",
            position: "marker",
            offerId: "o1",
            status: "paused",
          },
        ],
      }),
    });
    expect(approvedInlineAffiliateUrls(paused)).toEqual([]);
  });
});

describe("affiliatePreviewHtml", () => {
  const slot = config().placements[2]!;
  it("shows the slot as readers will get it, with the article's own wording", () => {
    const html = affiliatePreviewHtml(
      { ...slot, display: { variant: "compact", heading: "この記事の一言", ctaLabel: "見る" } },
      preview().offers,
      providers,
    );
    expect(html).toContain("affiliate--compact");
    expect(html).toContain("この記事の一言");
    expect(html).toContain('href="https://www.trip.com/t/x"');
  });
  it("shows nothing when the partnership is paused, as the build does", () => {
    const paused = providers.map((p) => ({ ...p, status: "suspended" as const }));
    expect(affiliatePreviewHtml(slot, preview().offers, paused)).toBeNull();
  });
  it("shows the registry's current name", () => {
    const renamed = providers.map((p) => (p.id === "tripcom" ? { ...p, name: "Trip" } : p));
    expect(affiliatePreviewHtml(slot, preview().offers, renamed)).toContain("広告・Trip<");
  });
  it("shows nothing real for an offer that would not be published", () => {
    const offers = preview().offers.map((o) => ({ ...o, publicationApproved: false }));
    expect(affiliatePreviewHtml(slot, offers, providers)).toBeNull();
    expect(
      affiliatePreviewHtml({ ...slot, offerId: null }, preview().offers, providers),
    ).toBeNull();
  });
});
