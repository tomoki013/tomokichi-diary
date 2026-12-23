import { saveAffiliateProvider, type SavedAffiliateProvider } from "@tomokichi/application";
import {
  affiliatePolicyLine,
  affiliateProviderManifest,
  affiliateRegistryRevision,
  affiliateSyncChecks,
  hasAffiliatePolicyMarker,
  type AffiliatePolicyStateDto,
  type AffiliateProvider,
  type AffiliateRegistryDto,
  type AffiliateRegistryPushDto,
  type AffiliateStatusResultDto,
} from "@tomokichi/contracts";
import type { ArticleId, RoutePath } from "@tomokichi/domain";
import { publicationStatus } from "../../publication.js";
import { unwrapAs, type Handlers, type OpScope } from "../scope.js";
import { call, remoteConfig } from "./analytics-remote.js";

type Names = "provider.list" | "provider.status" | "provider.save" | "provider.sync";

const POLICY_PATH = "/legal/affiliates" as RoutePath;

async function policyState(
  { ctx }: OpScope,
  providers: readonly AffiliateProvider[],
): Promise<AffiliatePolicyStateDto> {
  const route = await ctx.repos.routes.findByPath(POLICY_PATH);
  const page = route?.targetId
    ? await ctx.repos.articles.findById(route.targetId as unknown as ArticleId)
    : null;
  const ids = [page?.publishedRevisionId, page?.currentRevisionId].filter((id) => id != null);
  const revisions = ids.length ? await ctx.repos.revisions.listByIds([...new Set(ids)]) : [];
  const linked = (id: string | null | undefined) =>
    revisions.some((r) => r.id === id && hasAffiliatePolicyMarker(r.bodyMarkdown));
  return {
    path: POLICY_PATH,
    linked: linked(page?.publishedRevisionId),
    draftLinked: linked(page?.currentRevisionId),
    changedAt:
      providers
        .flatMap((p) => p.policyUpdatedAt ?? [])
        .toSorted()
        .at(-1) ?? null,
  };
}

async function registry(scope: OpScope): Promise<AffiliateRegistryDto> {
  const providers = await scope.ctx.repos.affiliateProviders.list();
  const [policy, publication] = await Promise.all([
    policyState(scope, providers),
    publicationStatus(scope.db(), Boolean(scope.env.GITHUB_PUBLISH_TOKEN)),
  ]);
  return { registryRevision: affiliateRegistryRevision(providers), providers, policy, publication };
}

/**
 * Tells the analytics platform about the registry. A failure never undoes the
 * save: the platform keeps its last good copy and its daily collection reads
 * the registry again.
 */
async function push(scope: OpScope): Promise<AffiliateRegistryPushDto> {
  const remote = remoteConfig(scope.env);
  if (!remote)
    return { state: "unconfigured", message: "分析基盤の接続設定がないため送っていません" };
  try {
    const providers = await scope.ctx.repos.affiliateProviders.list();
    await call(remote, "affiliate/registry", {
      method: "POST",
      body: affiliateProviderManifest(providers, new Date().toISOString()),
    });
    return { state: "accepted", message: "分析基盤へ送りました" };
  } catch (error) {
    scope.ctx.logger.error("affiliate_registry.push_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return {
      state: "failed",
      message: `分析基盤へ送れませんでした（保存は済んでいます）: ${error instanceof Error ? error.message : "不明なエラー"}`,
    };
  }
}

export const providerHandlers: Handlers<Names> = {
  "provider.list": registry,

  "provider.status": async (scope) => {
    const current = await registry(scope);
    const remote = remoteConfig(scope.env);
    let platform: AffiliateStatusResultDto | null = null;
    if (remote)
      try {
        platform = await call<AffiliateStatusResultDto>(remote, "affiliate");
      } catch {
        // Reported as "unknown": the registry itself is still readable.
      }
    return { ...current, checks: affiliateSyncChecks(current, platform) };
  },

  "provider.save": async (scope, { provider: input, expectedRevision }) => {
    const { provider, previous, changed } = unwrapAs<SavedAffiliateProvider>(
      await saveAffiliateProvider(scope.ctx, input, expectedRevision),
    );
    if (!changed) return { provider, changed, publication: null, analytics: null };
    const listChanged =
      affiliatePolicyLine(provider) !== (previous ? affiliatePolicyLine(previous) : null);
    const linksChanged =
      previous !== null &&
      (previous.name !== provider.name ||
        (previous.status === "active") !== (provider.status === "active"));
    const rebuild =
      linksChanged ||
      (listChanged &&
        (await policyState(scope, await scope.ctx.repos.affiliateProviders.list())).linked);
    return {
      provider,
      changed,
      // Built from published revisions only: no draft goes out with it.
      publication: rebuild ? await scope.publishSite() : null,
      analytics: await push(scope),
    };
  },

  "provider.sync": push,
};
