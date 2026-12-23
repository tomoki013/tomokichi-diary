import { describe, expect, it } from "vitest";
import {
  affiliateProviderHosts,
  affiliateProviderInputSchema,
  affiliateProviderManifest,
  affiliateProviderProblems,
  affiliateProviderSettings,
  isAffiliateUrl,
  parseAffiliateLinkRule,
  publicAffiliateProviders,
  renderAffiliatePolicy,
  type AffiliateProvider,
} from "../affiliate-providers.js";
import { validate } from "../validation.js";
import { affiliateSyncChecks, type AffiliateRegistryDto } from "../operations/providers.js";

const klook: AffiliateProvider = {
  id: "klook",
  name: "Klook",
  eventName: "Klook",
  officialUrl: "https://www.klook.com/ja/",
  status: "active",
  policyVisible: true,
  policyNote: "",
  links: ["www.klook.com/* aid=149879"],
  collectionMode: "file",
  adapter: "klook-report",
  attributionStatus: "unknown",
  revision: 2,
  policyUpdatedAt: null,
  updatedAt: "2026-12-23T00:00:00.000Z",
};
const omio: AffiliateProvider = {
  ...klook,
  id: "omio",
  name: "Omio",
  eventName: "Omio",
  links: ["omio.sjv.io/{id} u?@www.omio.com|www.omio.jp"],
  revision: 3,
};
const all = [klook, omio];

const link = (to: string) => `https://omio.sjv.io/oN3NYe?u=${encodeURIComponent(to)}`;

describe("tracking links", () => {
  it("accepts only the registered shape", () => {
    const base = "https://www.klook.com/ja/activity/2128-disney-resort-shang-hai/";
    expect(isAffiliateUrl("Klook", `${base}?aid=149879`, all)).toBe(true);
    expect(isAffiliateUrl("Klook", `${base}?aid=149879&aff_label1=shanghai`, all)).toBe(true);
    for (const url of [
      base,
      `${base}?aid=1`,
      `${base}?aid=149879&aid=1`,
      `${base}?AID=149879`,
      "http://www.klook.com/ja/?aid=149879",
      "https://klook.com/ja/?aid=149879",
      "https://www.klook.com.evil.test/ja/?aid=149879",
      "https://www.klook.com:8443/ja/?aid=149879",
      "https://user:pass@www.klook.com/ja/?aid=149879",
      "https://evil.test/?u=https://www.klook.com/?aid=149879",
      "javascript:alert(1)//www.klook.com/?aid=149879",
      null,
    ])
      expect(isAffiliateUrl("Klook", url, all), String(url)).toBe(false);
  });

  it("never counts one provider's link as another's", () => {
    expect(isAffiliateUrl("Omio", "https://www.klook.com/ja/?aid=149879", all)).toBe(false);
    expect(isAffiliateUrl("Unknown", "https://www.klook.com/ja/?aid=149879", all)).toBe(false);
    expect(isAffiliateUrl("", "https://www.klook.com/ja/?aid=149879", all)).toBe(false);
  });

  it("holds an optional destination to its listed hosts", () => {
    expect(isAffiliateUrl("Omio", "https://omio.sjv.io/oN3NYe", all)).toBe(true);
    expect(isAffiliateUrl("Omio", link("https://www.omio.jp/trains"), all)).toBe(true);
    expect(isAffiliateUrl("Omio", link("https://evil.test/"), all)).toBe(false);
    expect(isAffiliateUrl("Omio", `${link("https://www.omio.jp/")}&u=https://x.test`, all)).toBe(
      false,
    );
  });

  it("refuses rules that are ambiguous or too wide", () => {
    for (const rule of [
      "https://www.klook.com/",
      "*.klook.com/x",
      "www.klook.com",
      "www.klook.com/*",
      "WWW.klook.com/x",
      "tomokichidiary.com/x",
      "www.klook.com/a?b=1",
      "www.klook.com/x aid=1 aid=2",
      "www.klook.com/x u?@evil/",
    ])
      expect(parseAffiliateLinkRule(rule), rule).toHaveProperty("error");
    // A path that is also the name of an object's built-in is an ordinary path.
    expect(
      isAffiliateUrl("x", "https://a.example/constructor", [
        { id: "x", links: ["a.example/constructor"] },
      ]),
    ).toBe(true);
  });
});

describe("what may be registered", () => {
  const input = affiliateProviderSettings(klook);
  it("refuses a host another provider already uses", () => {
    const next = { ...input, id: "other", eventName: "Other", links: ["omio.sjv.io/{id}"] };
    expect(affiliateProviderProblems(next, all, null)).toEqual([
      expect.stringContaining("omio.sjv.io は Omio で使用中"),
    ]);
  });
  it("keeps the measured name, and never returns to draft", () => {
    expect(affiliateProviderProblems(input, all, klook)).toEqual([]);
    expect(affiliateProviderProblems({ ...input, eventName: "KLOOK" }, all, klook)).toHaveLength(1);
    expect(affiliateProviderProblems({ ...input, status: "draft" }, all, klook)).toHaveLength(1);
    expect(affiliateProviderProblems({ ...input, links: [] }, all, klook)).toHaveLength(1);
  });
  it("has no field for a credential and no way to write markup into the policy", () => {
    expect(validate(affiliateProviderInputSchema, input).ok).toBe(true);
    for (const bad of [
      { ...input, name: "<b>x</b>" },
      { ...input, name: "[x](https://evil.test)" },
      { ...input, policyNote: "a\n# b" },
      { ...input, id: "Klook" },
      { ...input, officialUrl: "javascript:alert(1)" },
      { ...input, status: "live" },
    ])
      expect(validate(affiliateProviderInputSchema, bad).ok, JSON.stringify(bad)).toBe(false);
  });
});

describe("what the registry writes elsewhere", () => {
  it("replaces only the marker line of the policy, with active approved programs", () => {
    const text = "前文。\n\n{{affiliate-providers}}\n\n文中の {{affiliate-providers}} は残す。";
    expect(renderAffiliatePolicy(text, [{ ...omio, policyNote: "条件の一文。" }, klook])).toBe(
      "前文。\n\n- Klook\n- Omio：条件の一文。\n\n文中の {{affiliate-providers}} は残す。",
    );
    for (const hidden of [
      { status: "draft" as const },
      { status: "suspended" as const },
      { status: "ended" as const },
      { policyVisible: false },
    ])
      expect(renderAffiliatePolicy(text, [omio, { ...klook, ...hidden }])).not.toContain("Klook");
    expect(renderAffiliatePolicy("本文だけ", all)).toBe("本文だけ");
  });

  it("keeps drafts out of the public data and the manifest, and ended ones in", () => {
    const providers = [
      { ...klook, status: "draft" as const },
      { ...omio, status: "ended" as const },
    ];
    expect(publicAffiliateProviders(providers)).toEqual([
      expect.objectContaining({ id: "omio", active: false }),
    ]);
    const manifest = affiliateProviderManifest(providers, "2026-12-23T00:00:00.000Z");
    expect(manifest.registryRevision).toBe(5);
    expect(manifest.providers).toEqual([
      {
        id: "omio",
        name: "Omio",
        eventName: "Omio",
        status: "ended",
        collectionMode: "file",
        adapter: "klook-report",
        attributionStatus: "unknown",
        hosts: ["omio.sjv.io"],
        revision: 3,
      },
    ]);
    expect(affiliateProviderHosts(klook)).toEqual(["www.klook.com"]);
  });
});

const platform = (state: string, registryCopy: object | undefined) =>
  ({
    providers: [
      { id: "klook", state },
      { id: "omio", state: "ok" },
    ],
    ...(registryCopy ? { registry: { differences: [], receivedAt: null, ...registryCopy } } : {}),
  }) as unknown as Parameters<typeof affiliateSyncChecks>[1];
const states = (r: AffiliateRegistryDto, p: Parameters<typeof affiliateSyncChecks>[1]) =>
  Object.fromEntries(affiliateSyncChecks(r, p).map((c) => [c.key, c.state]));

describe("affiliateSyncChecks", () => {
  const registry = {
    registryRevision: 5,
    providers: all,
    policy: { path: "/legal/affiliates", linked: true, draftLinked: true, changedAt: null },
    publication: { state: "deployed", deployedAt: "2026-12-23T00:00:00.000Z" },
  } as unknown as AffiliateRegistryDto;
  it("tells agreement, comparison, a stale copy and an unsupported adapter apart", () => {
    const active = { mode: "active", revision: 5 };
    expect(states(registry, platform("ok", active))).toEqual({
      policy: "ok",
      analytics: "ok",
      adapters: "ok",
    });
    expect(states(registry, platform("unsupported", active)).adapters).toBe("problem");
    expect(states(registry, platform("ok", { mode: "active", revision: 4 })).analytics).toBe(
      "problem",
    );
    expect(states(registry, platform("ok", { mode: "shadow", revision: 5 })).analytics).toBe(
      "waiting",
    );
    expect(states(registry, platform("ok", undefined)).analytics).toBe("problem");
    expect(states(registry, null).analytics).toBe("unknown");
  });

  it("does not call the policy up to date before the site has the change", () => {
    const changed = {
      ...registry,
      policy: { ...registry.policy, changedAt: "2026-12-23T01:00:00.000Z" },
    };
    expect(states(changed, null).policy).toBe("waiting");
    const failed = { ...registry, publication: { ...registry.publication!, state: "failed" } };
    expect(states(failed as AffiliateRegistryDto, null).policy).toBe("problem");
    const handwritten = { ...registry, policy: { ...registry.policy, linked: false } };
    expect(states(handwritten, null).policy).toBe("problem");
  });
});
