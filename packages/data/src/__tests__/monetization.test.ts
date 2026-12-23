import { it, expect } from "vitest";
import {
  buildExportFiles,
  parseExportFiles,
  EMPTY_SNAPSHOT,
  publicMonetizationOnly,
} from "../index.js";
import { LEGACY_AFFILIATE_PROVIDERS as P, type PublicMonetization } from "@tomokichi/contracts";
it("repeats the public allowlist on export and import, independent of affiliate flags", () => {
  const raw = {
    articleId: "test",
    enabled: true,
    placement: {
      key: "safe-key",
      position: "article_end",
      adUnit: "7152502134",
      url: "SECRET_URL",
    },
    experiment: null,
    affiliateEnabled: true,
    offers: [{ name: "SECRET_NAME" }],
  } as unknown as PublicMonetization;
  const files = buildExportFiles({ ...EMPTY_SNAPSHOT, monetization: [raw] });
  expect(JSON.stringify(files)).not.toContain("SECRET_");
  expect(JSON.stringify(files)).not.toContain("affiliateEnabled");
  const snapshot = parseExportFiles((path) =>
    path === "monetization.json" ? JSON.stringify([raw]) : null,
  );
  expect(snapshot.monetization).toEqual(publicMonetizationOnly([raw], P));
  expect(JSON.stringify(snapshot)).not.toContain("SECRET_");
});
it("rechecks approved presentation and strips private fields at both export boundaries", () => {
  const affiliate = {
    key: "booking",
    position: "article_end",
    provider: "Trip.com",
    heading: "予約を比較",
    description: "掲載する説明",
    url: "https://www.trip.com/t/FixtureLink",
    format: "booking_card",
    notes: "SECRET_NOTE",
    offerId: "SECRET_ID",
  };
  const raw = {
    articleId: "article",
    enabled: false,
    placement: null,
    experiment: null,
    affiliates: [affiliate],
  } as unknown as PublicMonetization;
  const result = publicMonetizationOnly([raw], P);
  expect(result[0]?.affiliates).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain("SECRET_");
  for (const url of ["https://evil.test/", "javascript:alert(1)"])
    expect(
      publicMonetizationOnly(
        [{ ...raw, affiliates: [{ ...affiliate, url }] } as PublicMonetization],
        P,
      )[0]?.affiliates,
    ).toBeUndefined();
  expect(
    publicMonetizationOnly(
      [{ ...raw, affiliates: [affiliate, affiliate] } as PublicMonetization],
      P,
    )[0]?.affiliates,
  ).toBeUndefined();
});
const item = (key: string, extra: Record<string, unknown>) => ({
  key,
  position: "marker",
  provider: "Omio",
  heading: "見出し",
  description: "",
  url: "https://omio.sjv.io/oN3NYe",
  format: "booking_card",
  ...extra,
});
it("passes the article's look and wording through, up to three introductions", () => {
  const raw = {
    articleId: "article",
    enabled: true,
    placement: null,
    experiment: null,
    affiliates: [
      item("a", { variant: "compact", ctaLabel: "空席・料金を見る", secret: "SECRET_X" }),
      item("b", {
        variant: "card",
        routes: ["バルセロナ → マドリード"],
        image: {
          storageKey: "images/a.jpg",
          alt: "写真",
          width: 10,
          height: 20,
          extra: "SECRET_I",
        },
      }),
      item("c", { variant: "text" }),
    ],
  } as unknown as PublicMonetization;
  const [result] = publicMonetizationOnly([raw], P);
  expect(result?.affiliates?.map((p) => [p.key, p.variant, p.ctaLabel, p.routes])).toEqual([
    ["a", "compact", "空席・料金を見る", undefined],
    ["b", "card", undefined, ["バルセロナ → マドリード"]],
    ["c", "text", undefined, undefined],
  ]);
  expect(result?.affiliates?.[1]?.image).toEqual({
    storageKey: "images/a.jpg",
    alt: "写真",
    width: 10,
    height: 20,
  });
  expect(JSON.stringify(result)).not.toContain("SECRET_");
  const four = { ...raw, affiliates: [...raw.affiliates!, item("d", {})] } as PublicMonetization;
  expect(publicMonetizationOnly([four], P)[0]?.affiliates).toBeUndefined();
});

const change = (id: string, patch: object) => P.map((p) => (p.id === id ? { ...p, ...patch } : p));
it("lets the registry decide last: a stopped partnership's links go, a new name shows", () => {
  const raw = {
    articleId: "article",
    enabled: true,
    placement: null,
    experiment: null,
    affiliates: [
      item("a", {}),
      item("b", { provider: "Trip.com", url: "https://www.trip.com/t/FixtureLink" }),
    ],
  } as unknown as PublicMonetization;
  expect(
    publicMonetizationOnly([raw], change("omio", { active: false }))[0]?.affiliates?.map(
      (a) => a.key,
    ),
  ).toEqual(["b"]);
  // A link shape taken out of the registry costs only that provider's links.
  for (const links of [[], ["omio.sjv.io/c/{n}/{n}/{n}"]])
    expect(
      publicMonetizationOnly([raw], change("omio", { links }))[0]?.affiliates?.map((a) => a.key),
    ).toEqual(["b"]);
  const renamed = publicMonetizationOnly([raw], change("omio", { name: "オミオ" }))[0]?.affiliates;
  expect(renamed?.[0]).toMatchObject({ provider: "Omio", providerLabel: "オミオ" });
  expect(renamed?.[1]).not.toHaveProperty("providerLabel");
});
