import { v, type Validator } from "./validation.js";

/**
 * The affiliate provider registry: the one place a provider is registered or
 * changed. Everything that names a provider reads it from here — which links
 * may be published as ads, the hosts click measurement knows, the providers
 * the affiliate policy lists, and the providers Tomokichi Analytics collects
 * and imports. See docs/features/affiliate-providers.md.
 *
 * It never holds a credential, a cookie or anything out of a report.
 */
export const AFFILIATE_PROVIDER_STATUSES = ["draft", "active", "suspended", "ended"] as const;
export type AffiliateProviderStatus = (typeof AFFILIATE_PROVIDER_STATUSES)[number];
export const AFFILIATE_COLLECTION_MODES = ["disabled", "file", "api"] as const;
export type AffiliateCollectionMode = (typeof AFFILIATE_COLLECTION_MODES)[number];
export const AFFILIATE_ATTRIBUTION_STATUSES = ["unknown", "verified"] as const;

export interface AffiliateProvider {
  /** Fixed once registered: collected results are stored under it. */
  id: string;
  /** The name readers see. */
  name: string;
  /**
   * The GA4 `provider` value and the value offers carry. Fixed once
   * registered, so renaming the brand never splits its history.
   */
  eventName: string;
  officialUrl: string | null;
  /** The partnership itself. Offers are approved for publication one by one, separately. */
  status: AffiliateProviderStatus;
  /** The owner has checked the terms and lists it in the affiliate policy. */
  policyVisible: boolean;
  /** A sentence the contract requires next to the name in the policy. */
  policyNote: string;
  /** Shapes of its tracking links (`parseAffiliateLinkRule`). */
  links: string[];
  collectionMode: AffiliateCollectionMode;
  /** The analytics platform's adapter. Null: none is implemented yet. */
  adapter: string | null;
  /** Whether its reports have been seen to return the id an article's link carried. */
  attributionStatus: (typeof AFFILIATE_ATTRIBUTION_STATUSES)[number];
  /** Goes up by one with every change. */
  revision: number;
  /** When what the policy says about it last changed. */
  policyUpdatedAt: string | null;
  updatedAt: string | null;
}
/** What a caller may set. */
export type AffiliateProviderInput = Omit<
  AffiliateProvider,
  "revision" | "policyUpdatedAt" | "updatedAt"
>;
/** The settable part of a stored provider, to edit and save again. */
export const affiliateProviderSettings = ({
  revision: _revision,
  policyUpdatedAt: _policyUpdatedAt,
  updatedAt: _updatedAt,
  ...settings
}: AffiliateProvider): AffiliateProviderInput => settings;
/** What leaves with the site's build: names and link shapes, no collection settings. */
export type PublicAffiliateProvider = Pick<
  AffiliateProvider,
  "id" | "name" | "eventName" | "links"
> & { active: boolean };

/** How a provider's name in an offer, a GA4 event or a report meets its id ("Trip.com" → "tripcom"). */
export const affiliateProviderKey = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function findAffiliateProvider<T extends { readonly id: string }>(
  providers: readonly T[],
  value: string,
): T | undefined {
  const key = affiliateProviderKey(value);
  return key ? providers.find((p) => p.id === key) : undefined;
}

// ---------------------------------------------------------------- link rules

interface LinkRule {
  readonly host: string;
  /** Path segments, or null for any path. */
  readonly path: readonly string[] | null;
  /** The last segment was `*`: anything may follow. */
  readonly open: boolean;
  readonly params: readonly { readonly name: string; readonly value: string }[];
  /** Optional parameter carrying the destination, and the hosts it may point to. */
  readonly destination: { readonly name: string; readonly hosts: readonly string[] } | null;
}
const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const LITERAL = /^[A-Za-z0-9._~-]{1,100}$/;
const OWN_HOST = /(?:^|\.)tomokichidiary\.com$/;
const PLACEHOLDERS: ReadonlyMap<string, RegExp> = new Map([
  ["{n}", /^[1-9]\d{0,19}$/],
  ["{id}", /^[A-Za-z0-9]{1,100}$/],
]);
const fits = (pattern: string, value: string, ignoreCase: boolean) =>
  PLACEHOLDERS.get(pattern)?.test(value) ??
  (ignoreCase ? pattern.toLowerCase() === value.toLowerCase() : pattern === value);

/**
 * One allowed shape of a tracking link:
 *
 *     www.klook.com/* aid=149879
 *     www.trip.com/t/{id}
 *     omio.sjv.io/{id} u?@www.omio.com|www.omio.jp
 *
 * An exact host, a path (`{id}` letters and digits, `{n}` a number, a closing
 * `*` anything), then the parameters that must be there exactly once. `u?@…`
 * is an optional parameter that may only point to the listed hosts. There are
 * no regular expressions and no wildcard hosts on purpose: a typo cannot turn
 * an ordinary link into an ad.
 */
export function parseAffiliateLinkRule(text: string): LinkRule | { readonly error: string } {
  const [target = "", ...rest] = text.trim().split(/\s+/);
  if (text.length > 400) return { error: "リンクの形が長すぎます" };
  const slash = target.indexOf("/");
  const host = slash < 0 ? target : target.slice(0, slash);
  if (!HOST.test(host))
    return { error: `ホスト名を小文字で正確に書いてください（https:// は不要）: ${target}` };
  if (OWN_HOST.test(host)) return { error: "自分のサイトは提携先に登録できません" };
  let segments = slash < 0 ? ["*"] : target.slice(slash + 1).split("/");
  const open = segments.at(-1) === "*";
  if (open) segments = segments.slice(0, -1);
  if (segments.some((s) => !PLACEHOLDERS.has(s) && !LITERAL.test(s)))
    return { error: `パスに使えるのは英数字・{id}・{n}・末尾の * だけです: ${target}` };
  const params: { name: string; value: string }[] = [];
  let destination: LinkRule["destination"] = null;
  for (const part of rest) {
    const optional = part.indexOf("?@");
    if (optional > 0) {
      const name = part.slice(0, optional);
      const hosts = part.slice(optional + 2).split("|");
      if (destination || !PARAM_NAME.test(name) || !hosts.every((h) => HOST.test(h)))
        return { error: `転送先の指定が正しくありません: ${part}` };
      destination = { name, hosts };
      continue;
    }
    const equals = part.indexOf("=");
    const name = part.slice(0, Math.max(equals, 0));
    const value = part.slice(equals + 1);
    if (!PARAM_NAME.test(name) || (!PLACEHOLDERS.has(value) && !LITERAL.test(value)))
      return { error: `パラメータは 名前=値 で書いてください（値は {n}・{id} も可）: ${part}` };
    if (params.some((p) => p.name === name))
      return { error: `パラメータが重複しています: ${name}` };
    params.push({ name, value });
  }
  if (open && !segments.length && !params.length)
    return {
      error: `${host} の全リンクが広告扱いになります。パスかパラメータ（提携IDなど）で絞ってください`,
    };
  return { host, path: open && !segments.length ? null : segments, open, params, destination };
}

/** https, no credentials, no port: what every tracking link must be before its shape is looked at. */
function plainHttps(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 2048 || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password && !url.port ? url : null;
}

function matchesRule(rule: LinkRule, url: URL): boolean {
  if (url.hostname !== rule.host) return false;
  if (rule.path) {
    const segments = url.pathname.slice(1).split("/");
    if (rule.open ? segments.length <= rule.path.length : segments.length !== rule.path.length)
      return false;
    if (!rule.path.every((pattern, i) => fits(pattern, segments[i]!, true))) return false;
  }
  for (const { name, value } of rule.params) {
    const given = url.searchParams.getAll(name);
    if (given.length !== 1 || !fits(value, given[0]!, false)) return false;
  }
  if (rule.destination) {
    const given = url.searchParams.getAll(rule.destination.name);
    if (given.length > 1) return false;
    if (given[0]) {
      const target = plainHttps(given[0]);
      if (!target || !rule.destination.hosts.includes(target.hostname)) return false;
    }
  }
  return true;
}

/** Approved tracking-link shapes of one provider; never accepts arbitrary redirects. */
export function isAffiliateUrl(
  provider: string,
  value: unknown,
  providers: readonly Pick<AffiliateProvider, "id" | "links">[],
): value is string {
  const url = plainHttps(value);
  const found = url && findAffiliateProvider(providers, provider);
  if (!url || !found) return false;
  return found.links.some((text) => {
    const rule = parseAffiliateLinkRule(text);
    return !("error" in rule) && matchesRule(rule, url);
  });
}

/** The hosts a provider's tracking links live on. */
export function affiliateProviderHosts(provider: Pick<AffiliateProvider, "links">): string[] {
  const hosts = provider.links.flatMap((text) => {
    const rule = parseAffiliateLinkRule(text);
    return "error" in rule ? [] : [rule.host];
  });
  return [...new Set(hosts)];
}

// ------------------------------------------------------------------- checks

export const affiliateProviderInputSchema: Validator<AffiliateProviderInput> = v.object({
  id: v.describe(
    v.string({ min: 2, max: 40, pattern: /^[a-z][a-z0-9]*$/ }),
    "変えられない識別子（英小文字と数字。例: klook）。実績データの保存に使う",
  ),
  name: v.describe(
    v.string({
      min: 1,
      max: 60,
      pattern: /^[^\s<>[\]{}`*_|\\](?:[^<>[\]{}`*_|\\\r\n]*[^\s<>[\]{}`*_|\\])?$/,
    }),
    "読者に見せる名前",
  ),
  eventName: v.describe(
    v.string({ min: 2, max: 60, pattern: /^[A-Za-z0-9][A-Za-z0-9 .&-]*$/ }),
    "GA4 の provider と案件に入る値。登録後は変えられない。英数字だけにすると id と同じになること（例: Trip.com → tripcom）",
  ),
  officialUrl: v.describe(
    v.nullable(v.string({ max: 300, pattern: /^https:\/\/[^\s@]+$/ })),
    "公式サイトの URL",
  ),
  status: v.describe(
    v.literalUnion(AFFILIATE_PROVIDER_STATUSES),
    "提携の状態。draft（準備中・どこにも出ない）、active（提携中）、suspended（一時停止）、ended（終了）。active 以外では公開サイトの広告リンクが次の配信で消える。過去の実績は残る",
  ),
  policyVisible: v.describe(
    v.boolean(),
    "提携条件を確認し、アフィリエイトポリシーに名前を載せることを所有者が承認した",
  ),
  policyNote: v.describe(
    v.string({ max: 200, pattern: /^[^<>[\]{}`*_|\\\r\n]*$/ }),
    "契約上ポリシーに必要な一文。無ければ空",
  ),
  links: v.describe(
    v.array(v.string({ min: 4, max: 400 }), { max: 10 }),
    "広告リンクとして認める URL の形。例: www.klook.com/* aid=149879。{id} は英数字、{n} は数字、末尾の * は以降すべて",
  ),
  collectionMode: v.describe(
    v.literalUnion(AFFILIATE_COLLECTION_MODES),
    "実績の取得方法。disabled（取得しない）、file（レポートファイル）、api（自動）",
  ),
  adapter: v.describe(
    v.nullable(v.string({ min: 1, max: 40, pattern: /^[a-z0-9][a-z0-9-]{0,39}$/ })),
    "分析基盤で実装済みの取り込み処理の名前（impact / agoda-report / tripcom-report / klook-report）。まだ無ければ null",
  ),
  attributionStatus: v.describe(
    v.literalUnion(AFFILIATE_ATTRIBUTION_STATUSES),
    "レポートに記事の計測IDが返ることを実物で確かめたか",
  ),
}) as Validator<AffiliateProviderInput>;

/** What must hold beyond the shape of the fields. Empty means it may be saved. */
export function affiliateProviderProblems(
  next: AffiliateProviderInput,
  others: readonly AffiliateProvider[],
  old: AffiliateProvider | null,
): string[] {
  const problems: string[] = [];
  if (affiliateProviderKey(next.eventName) !== next.id)
    problems.push("計測用の名前は、英数字だけにしたときに識別子と同じになる必要があります");
  if (old && old.eventName !== next.eventName)
    problems.push("計測用の名前は変更できません（過去のクリックとつながらなくなります）");
  if (old && old.status !== "draft" && next.status === "draft")
    problems.push("一度有効にした提携先は準備中に戻せません。停止か終了にしてください");
  if (next.status === "active" && !next.links.length)
    problems.push("提携中にするには、広告リンクの形が1つ以上必要です");
  for (const text of next.links) {
    const rule = parseAffiliateLinkRule(text);
    if ("error" in rule) problems.push(rule.error);
  }
  for (const host of affiliateProviderHosts(next)) {
    const owner = others.find((o) => o.id !== next.id && affiliateProviderHosts(o).includes(host));
    if (owner)
      problems.push(
        `${host} は ${owner.name} で使用中です。1つのホストのクリックは1つの提携先にしか数えられません`,
      );
  }
  return problems;
}

/** Goes up with every change to any provider: providers are never deleted. */
export const affiliateRegistryRevision = (
  providers: readonly Pick<AffiliateProvider, "revision">[],
): number => providers.reduce((sum, p) => sum + p.revision, 0);

// -------------------------------------------------------------- projections

/** Drafts stay out of everything public. */
export function publicAffiliateProviders(
  providers: readonly AffiliateProvider[],
): PublicAffiliateProvider[] {
  return providers
    .filter((p) => p.status !== "draft")
    .map((p) => ({
      id: p.id,
      name: p.name,
      eventName: p.eventName,
      links: [...p.links],
      active: p.status === "active",
    }));
}

/** The paragraph of the affiliate policy the registry writes. */
export const AFFILIATE_POLICY_MARKER = "{{affiliate-providers}}";
const POLICY_MARKER_LINE = /^\{\{affiliate-providers\}\}[ \t]*$/gm;
export const hasAffiliatePolicyMarker = (markdown: string): boolean =>
  markdown.search(POLICY_MARKER_LINE) >= 0;

type PolicyFields = Pick<AffiliateProvider, "name" | "status" | "policyVisible" | "policyNote">;
/** One provider's line in the policy, or null when it is not listed. */
export const affiliatePolicyLine = (p: PolicyFields): string | null =>
  p.status === "active" && p.policyVisible
    ? `- ${p.name}${p.policyNote.trim() ? `：${p.policyNote.trim()}` : ""}`
    : null;
/** The policy body with the providers written in. The admin preview and the build share it. */
export function renderAffiliatePolicy(
  markdown: string,
  providers: readonly PolicyFields[],
): string {
  const lines = [...providers]
    .toSorted((a, b) => a.name.localeCompare(b.name, "ja"))
    .flatMap((p) => affiliatePolicyLine(p) ?? []);
  const list = lines.length ? lines.join("\n") : "現在、参加しているプログラムはありません。";
  return markdown.replace(POLICY_MARKER_LINE, () => list);
}

/** What Tomokichi Analytics is told (its docs/PROVIDERS.md). No links, no ids of ours, no drafts. */
export interface AffiliateProviderManifest {
  schemaVersion: 1;
  registryRevision: number;
  generatedAt: string;
  providers: {
    id: string;
    name: string;
    eventName: string;
    status: Exclude<AffiliateProviderStatus, "draft">;
    collectionMode: AffiliateCollectionMode;
    adapter: string | null;
    attributionStatus: AffiliateProvider["attributionStatus"];
    hosts: string[];
    revision: number;
  }[];
}
export function affiliateProviderManifest(
  providers: readonly AffiliateProvider[],
  generatedAt: string,
): AffiliateProviderManifest {
  return {
    schemaVersion: 1,
    registryRevision: affiliateRegistryRevision(providers),
    generatedAt,
    providers: providers
      .flatMap((p) =>
        p.status === "draft"
          ? []
          : [
              {
                id: p.id,
                name: p.name,
                eventName: p.eventName,
                status: p.status,
                collectionMode: p.collectionMode,
                adapter: p.adapter,
                attributionStatus: p.attributionStatus,
                hosts: affiliateProviderHosts(p).toSorted(),
                revision: p.revision,
              },
            ],
      )
      .toSorted((a, b) => a.id.localeCompare(b.id)),
  };
}

/**
 * The providers as they were before the registry, for reading an export
 * written without one. The registry in D1 is the authority; a new provider is
 * registered there, never here.
 */
export const LEGACY_AFFILIATE_PROVIDERS: readonly PublicAffiliateProvider[] = [
  {
    id: "tripcom",
    name: "Trip.com",
    eventName: "Trip.com",
    links: ["www.trip.com/t/{id}", "jp.trip.com/* Allianceid={n} SID={n}"],
    active: true,
  },
  {
    id: "agoda",
    name: "Agoda",
    eventName: "Agoda",
    links: ["www.agoda.com/partners/partnersearch.aspx cid={n}"],
    active: true,
  },
  {
    id: "omio",
    name: "Omio",
    eventName: "Omio",
    links: [
      "omio.sjv.io/{id} u?@www.omio.com|www.omio.jp|www.omio.co.uk",
      "omio.sjv.io/c/{n}/{n}/{n} u?@www.omio.com|www.omio.jp|www.omio.co.uk",
    ],
    active: true,
  },
];
