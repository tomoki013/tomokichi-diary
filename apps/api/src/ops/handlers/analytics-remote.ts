import type { Env } from "../../env.js";
import { OpError } from "../scope.js";

/**
 * Tomokichi Analytics as the analytics backend. The platform owns collection,
 * aggregation, analysis (BigQuery) and the MCP that reads them; this Worker only
 * forwards affiliate imports and recollection to it with a Cloudflare Access
 * service token. Nothing here reads D1.
 *
 * Needs ANALYTICS_BACKEND_URL plus the service token; without them every
 * analytics operation refuses (the D1 implementation was removed 2026-12-11).
 */
export const PROPERTY = "tomokichi-diary";

export interface RemoteConfig {
  base: string;
  clientId: string;
  clientSecret: string;
}

/** Null when the backend is not configured (or a scope was built without an environment). */
export function remoteConfig(env: Env | undefined): RemoteConfig | null {
  const base = env?.ANALYTICS_BACKEND_URL?.trim().replace(/\/+$/, "");
  const clientId = env?.ANALYTICS_ACCESS_CLIENT_ID?.trim();
  const clientSecret = env?.ANALYTICS_ACCESS_CLIENT_SECRET?.trim();
  if (!base || !clientId || !clientSecret) return null;
  return { base, clientId, clientSecret };
}

type Json = Record<string, unknown>;
type Fetcher = typeof fetch;

/** One call; errors become this API's stable codes, never the backend's raw body. */
export async function call<T = Json>(
  config: RemoteConfig,
  path: string,
  init: {
    method?: "GET" | "POST";
    query?: Record<string, string | number | undefined>;
    body?: unknown;
    timeoutMs?: number;
  } = {},
  fetcher: Fetcher = fetch,
): Promise<T> {
  const url = new URL(`${config.base}/v1/properties/${PROPERTY}/${path}`);
  for (const [key, value] of Object.entries(init.query ?? {}))
    if (value !== undefined) url.searchParams.set(key, String(value));
  let response: Response;
  try {
    response = await fetcher(url, {
      method: init.method ?? "GET",
      headers: {
        "cf-access-client-id": config.clientId,
        "cf-access-client-secret": config.clientSecret,
        accept: "application/json",
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      redirect: "manual",
      signal: AbortSignal.timeout(init.timeoutMs ?? 25000),
    });
  } catch {
    throw new OpError(
      "ANALYTICS_BACKEND_FAILED",
      "分析基盤に接続できませんでした。少し待って読み直してください",
      502,
    );
  }
  if (response.ok) return (await response.json()) as T;
  let code = "";
  let message = "";
  try {
    const body = (await response.json()) as { error?: { code?: string; message?: string } };
    code = body.error?.code ?? "";
    message = body.error?.message ?? "";
  } catch {
    // Access answers 401/302 with HTML when the service token is wrong or revoked.
  }
  if (response.status === 400 && code === "INVALID_RANGE")
    throw new OpError("ANALYTICS_INVALID_RANGE", message || "期間が正しくありません", 400);
  // 409 says why it cannot be done now (an older registry, a parser not verified yet).
  if (response.status === 400 || response.status === 404 || response.status === 409)
    throw new OpError(
      "ANALYTICS_INVALID_DATA",
      message || "分析基盤が要求を受け付けませんでした",
      400,
    );
  if (response.status === 503 && code === "INGESTION_UNAVAILABLE")
    throw new OpError(
      "ANALYTICS_UNCONFIGURED",
      "分析基盤でレポートの受け取りがまだ有効になっていません",
      503,
    );
  if (response.status === 429)
    throw new OpError(
      "ANALYTICS_RATE_LIMITED",
      "分析基盤が混み合っています。少し待ってください",
      429,
    );
  throw new OpError(
    "ANALYTICS_BACKEND_FAILED",
    response.status === 401 || response.status === 403 || response.status === 302
      ? "分析基盤への認証に失敗しました（サービストークンを確認してください）"
      : "分析基盤でエラーが起きました。少し待って読み直してください",
    502,
  );
}
