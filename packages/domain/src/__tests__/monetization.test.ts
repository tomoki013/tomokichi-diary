import { describe, expect, it } from "vitest";
import { LEGACY_AFFILIATE_PROVIDERS } from "@tomokichi/contracts";
import {
  AFFILIATE_ENABLED,
  AFFILIATE_RELEASE_APPROVED,
  DEFAULT_MONETIZATION_SETTINGS,
  defaultArticleMonetization,
  publicMonetization,
  validateMonetization,
  type MonetizationPlacement,
} from "../index.js";
const config = {
  ...defaultArticleMonetization(),
  placements: [
    {
      key: "stable-key",
      kind: "adsense" as const,
      position: "marker" as const,
      status: "ready" as const,
      adUnit: "7152502134",
      offerId: null,
    },
  ],
};
it("does not expose unapproved affiliate offers even with the global flag enabled", () => {
  expect(AFFILIATE_ENABLED && AFFILIATE_RELEASE_APPROVED).toBe(true);
  expect(DEFAULT_MONETIZATION_SETTINGS.affiliateEnabled).toBe(false);
  const result = publicMonetization(
    "article",
    {
      ...defaultArticleMonetization(),
      mode: "affiliate",
      placements: [{ ...config.placements[0]!, kind: "affiliate", offerId: "SECRET" }],
    },
    {
      ...DEFAULT_MONETIZATION_SETTINGS,
      affiliateEnabled: true,
    } as unknown as typeof DEFAULT_MONETIZATION_SETTINGS,
    null,
  );
  expect(result.placement).toBeNull();
  expect(JSON.stringify(result)).not.toContain("SECRET");
});
it("preserves an article's enrollment when it is published during a site-wide pause", () => {
  const settings = { ...DEFAULT_MONETIZATION_SETTINGS, adsEnabled: false };
  const on = defaultArticleMonetization();
  expect(publicMonetization("article", on, settings, null).enabled).toBe(true);
  expect(publicMonetization("article", { ...on, adsEnabled: false }, settings, null).enabled).toBe(
    false,
  );
});

const providers = LEGACY_AFFILIATE_PROVIDERS.map((p) => ({ ...p, status: "active" as const }));

describe("affiliate introductions (2026-12 redesign)", () => {
  const offer = {
    id: "01a14851-ad59-7951-9f26-33a8be41b6e3",
    name: "Omio",
    provider: "Omio",
    category: "rail",
    heading: "Omioで鉄道・バスの便を比較する",
    description: "案件の紹介文",
    imageUrl: null,
    url: "https://omio.sjv.io/oN3NYe",
    format: "booking_card" as const,
    notes: "",
    status: "ready" as const,
    checkedAt: "2026-12-01T00:00:00.000Z",
    publicationApproved: true,
    updatedAt: null,
  };
  const settings = { ...DEFAULT_MONETIZATION_SETTINGS, affiliateEnabled: true };
  const slot = (key: string, display?: MonetizationPlacement["display"]) => ({
    key,
    kind: "affiliate" as const,
    position: "marker" as const,
    status: "ready" as const,
    adUnit: "7152502134",
    offerId: offer.id,
    ...(display ? { display } : {}),
  });
  const intro = "導入の段落です。\n\n";
  const long = "本文".repeat(400);
  const body = (keys: string[]) =>
    `${intro}{{monetization:${keys[0]}}}\n\n## 見出し\n\n${long}\n\n{{monetization:${keys[1]}}}\n\n${long}\n\n{{monetization:${keys[2]}}}\n\n最後の段落。`;

  it("takes the article's own wording first and the offer's for what it leaves out", () => {
    const result = publicMonetization(
      "article",
      {
        ...defaultArticleMonetization(),
        mode: "hybrid",
        placements: [
          slot("intro", {
            variant: "compact",
            heading: "スペインの鉄道をまとめて比較",
            ctaLabel: "空席・料金を見る",
          }),
          slot("card", { variant: "card", routes: [" バルセロナ → マドリード ", ""] }),
        ],
      },
      settings,
      null,
      [offer],
      undefined,
      providers,
    );
    expect(result.affiliates).toEqual([
      expect.objectContaining({
        key: "intro",
        variant: "compact",
        heading: "スペインの鉄道をまとめて比較",
        description: "案件の紹介文",
        ctaLabel: "空席・料金を見る",
      }),
      expect.objectContaining({
        key: "card",
        variant: "card",
        heading: offer.heading,
        routes: ["バルセロナ → マドリード"],
      }),
    ]);
    expect(result.affiliates?.[1]).not.toHaveProperty("ctaLabel");
  });

  it("keeps a placement saved before the redesign exactly as it was", () => {
    const result = publicMonetization(
      "article",
      { ...defaultArticleMonetization(), mode: "hybrid", placements: [slot("old")] },
      settings,
      null,
      [offer],
      undefined,
      providers,
    );
    expect(result.affiliates?.[0]).toEqual({
      key: "old",
      position: "marker",
      provider: "Omio",
      url: offer.url,
      format: "booking_card",
      heading: offer.heading,
      description: offer.description,
      trackingOfferId: offer.id,
    });
  });

  it("allows three introductions, and a compact or text one right after the opening", () => {
    const placements = [
      slot("a", { variant: "compact" }),
      slot("b", { variant: "card" }),
      slot("c", { variant: "text" }),
    ];
    const article = { ...defaultArticleMonetization(), mode: "hybrid" as const, placements };
    expect(validateMonetization(article, body(["a", "b", "c"]), settings)).toEqual([]);
    const four = { ...article, placements: [...placements, slot("d", { variant: "text" })] };
    expect(
      validateMonetization(
        four,
        `${body(["a", "b", "c"])}\n\n{{monetization:d}}\n\n終わり。`,
        settings,
      ).map((e) => e.message),
    ).toContain("アフィリエイト紹介は1記事3件までです");
  });

  it("still keeps a booking card out of the opening", () => {
    const article = {
      ...defaultArticleMonetization(),
      mode: "hybrid" as const,
      placements: [slot("a", { variant: "card" }), slot("b"), slot("c", { variant: "text" })],
    };
    expect(
      validateMonetization(article, body(["a", "b", "c"]), settings).map((e) => e.message),
    ).toEqual([expect.stringContaining("配置 a は導入文から十分に離してください")]);
  });

  it("publishes a card's photo by its library path, and no photo on other looks", () => {
    const image = { mediaId: "photo", alt: " 発車案内板 ", focusY: 25 };
    const result = publicMonetization(
      "article",
      {
        ...defaultArticleMonetization(),
        mode: "hybrid",
        placements: [
          slot("card", { variant: "card", image }),
          slot("inherits", { image }),
          slot("missing", { variant: "card", image: { mediaId: "gone", alt: "x" } }),
        ],
      },
      settings,
      null,
      [offer],
      (id) => (id === "photo" ? { storageKey: "images/a.jpg", width: 509, height: 904 } : null),
      providers,
    );
    const photo = {
      storageKey: "images/a.jpg",
      alt: "発車案内板",
      width: 509,
      height: 904,
      focusY: 25,
    };
    expect(result.affiliates?.map((p) => p.image)).toEqual([photo, photo, undefined]);
    const article = {
      ...defaultArticleMonetization(),
      mode: "hybrid" as const,
      placements: [slot("a", { variant: "compact", image })],
    };
    expect(
      validateMonetization(article, `${intro}{{monetization:a}}`, settings).map((e) => e.message),
    ).toContain("配置 a の写真はカードだけに出せます");
  });

  it("refuses display settings on an AdSense slot", () => {
    const article = {
      ...defaultArticleMonetization(),
      placements: [
        { ...defaultArticleMonetization().placements[0]!, display: { variant: "card" as const } },
      ],
    };
    expect(validateMonetization(article, "本文", settings).map((e) => e.message)).toContain(
      "配置 article-end の表示設定はアフィリエイト紹介だけに使えます",
    );
  });
});
