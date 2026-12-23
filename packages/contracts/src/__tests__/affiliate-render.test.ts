import { describe, expect, it } from "vitest";
import { LEGACY_AFFILIATE_PROVIDERS } from "../affiliate-providers.js";
import { renderAffiliatePlacement } from "../affiliate-render.js";
import { isPublicAffiliatePlacement, type PublicAffiliatePlacement } from "../monetization.js";

const base: PublicAffiliatePlacement = {
  key: "omio-intro",
  position: "marker",
  provider: "Omio",
  heading: "スペインの鉄道をまとめて比較",
  description: "",
  url: "https://omio.sjv.io/oN3NYe",
  format: "booking_card",
};

describe("renderAffiliatePlacement", () => {
  it("compact: label, one line and a button, marked as an ad", () => {
    const html = renderAffiliatePlacement({
      ...base,
      variant: "compact",
      ctaLabel: "空席・料金を見る",
    });
    expect(html).toContain('class="affiliate affiliate--compact"');
    expect(html).toContain('data-affiliate-placement="omio-intro"');
    expect(html).toContain('data-affiliate-variant="compact"');
    expect(html).toContain(">広告・Omio<");
    expect(html).toContain('rel="sponsored nofollow noopener"');
    expect(html).toContain("空席・料金を見る");
    expect(html).not.toMatch(/<img|<script|<h\d/);
  });

  it("card: heading, text and routes as plain text, never as links", () => {
    const html = renderAffiliatePlacement({
      ...base,
      key: "card",
      variant: "card",
      heading: "今回利用した予約サービス",
      description: "複数の鉄道会社の時刻と料金を日本語でまとめて比較できます。",
      routes: ["バルセロナ → マドリード", "マドリード → トレド"],
    });
    expect(html).toContain(
      '<ul class="affiliate__routes"><li>バルセロナ → マドリード</li><li>マドリード → トレド</li></ul>',
    );
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain("Omioで料金・予約を見る");
  });

  it("text: the article's sentence, then the link and its label", () => {
    const html = renderAffiliatePlacement({
      ...base,
      key: "end",
      variant: "text",
      description: "スペインの鉄道を予約するなら、Omioで空席と運賃を比較できます。",
      ctaLabel: "Omioで列車を探す",
    });
    expect(html).toMatch(/^<p class="affiliate affiliate--text"/);
    expect(html).toContain('比較できます。 <a class="affiliate__link"');
    expect(html).toContain("（広告・Omio）");
  });

  it("keeps pre-redesign placements: card from booking_card, text from text without the offer's blurb", () => {
    expect(renderAffiliatePlacement(base)).toContain("affiliate--card");
    const text = renderAffiliatePlacement({ ...base, format: "text", description: "案件の紹介文" });
    expect(text).toContain("affiliate--text");
    expect(text).not.toContain("案件の紹介文");
    expect(text).toContain(`>${base.heading}<`);
  });

  it("card: draws the owner's photo only when the page can resolve it", () => {
    const card = {
      ...base,
      variant: "card" as const,
      image: {
        storageKey: "images/Spain/sants-board.jpg",
        alt: "サンツ駅の発車案内板",
        width: 509,
        height: 904,
        focusY: 25,
      },
    };
    expect(renderAffiliatePlacement(card)).not.toContain("<img");
    const html = renderAffiliatePlacement(card, {
      imageSrc: (key) => `https://media.example/${key}`,
    });
    expect(html).toContain("affiliate--photo");
    expect(html).toContain("--affiliate-focus:25%");
    expect(html).toContain(
      '<img src="https://media.example/images/Spain/sants-board.jpg" alt="サンツ駅の発車案内板" width="509" height="904" loading="lazy" decoding="async">',
    );
    // Never on the shorter looks.
    expect(
      renderAffiliatePlacement({ ...card, variant: "compact" }, { imageSrc: (k) => k }),
    ).not.toContain("<img");
  });

  it("escapes every text it prints", () => {
    const html = renderAffiliatePlacement({
      ...base,
      variant: "card",
      heading: '<b>"x"</b>',
      routes: ["<i>"],
    });
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;&quot;x&quot;&lt;/b&gt;");
    expect(html).toContain("<li>&lt;i&gt;</li>");
  });
});

const isPublic = (value: unknown) => isPublicAffiliatePlacement(value, LEGACY_AFFILIATE_PROVIDERS);

describe("isPublicAffiliatePlacement", () => {
  it("accepts the new optional fields and refuses bad ones", () => {
    expect(
      isPublic({
        ...base,
        variant: "compact",
        ctaLabel: "見る",
        routes: ["A → B"],
      }),
    ).toBe(true);
    expect(isPublic({ ...base, variant: "banner" })).toBe(false);
    expect(isPublic({ ...base, routes: [""] })).toBe(false);
    expect(isPublic({ ...base, routes: Array(7).fill("A") })).toBe(false);
    expect(isPublic({ ...base, ctaLabel: "x".repeat(41) })).toBe(false);
    const image = { storageKey: "images/a.jpg", alt: "写真", width: 10, height: 20 };
    expect(isPublic({ ...base, image })).toBe(true);
    for (const bad of [
      { ...image, storageKey: "https://evil.example/a.jpg" },
      { ...image, storageKey: "images/../secret" },
      { ...image, storageKey: 'images/a.jpg" onerror="x' },
      { ...image, alt: "" },
      { ...image, width: -1 },
      { ...image, focusY: 101 },
    ])
      expect(isPublic({ ...base, image: bad })).toBe(false);
  });
});
