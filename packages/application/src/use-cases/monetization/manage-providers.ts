import {
  affiliatePolicyLine,
  affiliateProviderProblems,
  findAffiliateProvider,
  isAffiliateUrl,
  type AffiliateProvider,
  type AffiliateProviderInput,
} from "@tomokichi/contracts";
import { err, ok } from "@tomokichi/domain";
import type { AppContext } from "../../context.js";

export interface SavedAffiliateProvider {
  provider: AffiliateProvider;
  /** What it replaced; null for a new provider. */
  previous: AffiliateProvider | null;
  changed: boolean;
}

/** Order-independent comparison of the fields a caller may set. */
const sameSettings = (a: AffiliateProviderInput, b: AffiliateProvider) =>
  (Object.keys(a) as (keyof AffiliateProviderInput)[]).every(
    (key) => JSON.stringify(a[key]) === JSON.stringify(b[key]),
  );

/**
 * Registers or changes a provider: the only way into the registry, for the
 * admin and the Operator MCP alike. `expectedRevision` is the revision the
 * caller edited, null for a new provider. Repeating a save that already went
 * through answers with what is stored, so a retry never makes a second change.
 */
export async function saveAffiliateProvider(
  ctx: AppContext,
  input: AffiliateProviderInput,
  expectedRevision: number | null,
) {
  const providers = await ctx.repos.affiliateProviders.list();
  const old = providers.find((p) => p.id === input.id) ?? null;
  if (old && sameSettings(input, old)) return ok({ provider: old, previous: old, changed: false });
  if ((old?.revision ?? null) !== expectedRevision)
    return err({
      code: "API_CONFLICT" as const,
      message: old
        ? `${old.name} は別の操作で変更されています（現在の版 ${old.revision}）。読み直してからやり直してください`
        : "この提携先はまだ登録されていません。新規登録では版を null にしてください",
    });
  const problems = affiliateProviderProblems(input, providers, old);
  // Tightening the link shapes must not quietly take approved links off the site.
  for (const offer of await ctx.repos.monetization.offers())
    if (
      offer.publicationApproved &&
      findAffiliateProvider([input], offer.provider) &&
      !isAffiliateUrl(offer.provider, offer.url, [input])
    )
      problems.push(`承認済みの案件「${offer.name}」のリンクが、この形に合いません`);
  if (problems.length)
    return err(...problems.map((message) => ({ code: "MONETIZATION_INVALID" as const, message })));

  const now = ctx.clock.now();
  const provider: AffiliateProvider = {
    ...input,
    revision: (old?.revision ?? 0) + 1,
    policyUpdatedAt:
      affiliatePolicyLine(input) === (old ? affiliatePolicyLine(old) : null)
        ? (old?.policyUpdatedAt ?? null)
        : now,
    updatedAt: now,
  };
  if (!(await ctx.repos.affiliateProviders.save(provider)))
    return err({
      code: "API_CONFLICT" as const,
      message: "同時に別の変更が保存されました。読み直してからやり直してください",
    });
  return ok({ provider, previous: old, changed: true });
}
