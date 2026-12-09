import type { D1Like } from "@tomokichi/infra-d1";
import type { R2Like } from "@tomokichi/infra-r2";
import type { IntakeBinding, ProjectOperatorApi } from "@inquiry-platform/sdk";

/**
 * The Worker's bindings and configuration. This is the only place in the API
 * that names a Cloudflare product; everything below the HTTP layer sees the
 * ports instead (instruction §72).
 */
export interface Env {
  DB: D1Like;
  /** Private management entrypoint for listing and revoking OAuth grants. */
  MCP_CONNECTIONS?: { fetch(request: Request): Promise<Response> };
  MEDIA: R2Like;
  /** Shared secret for the admin API. Set with `cf workers secrets update ADMIN_TOKEN --worker tomokichi-diary-api --type secret_text`. */
  ADMIN_TOKEN?: string;
  /** Dedicated bearer identity for the local stdio Operator MCP process. */
  LOCAL_OPERATOR_TOKEN?: string;
  /** Fine-grained GitHub token: this repository's Actions write permission only. */
  GITHUB_PUBLISH_TOKEN?: string;
  /** This repository Actions write only; separate from content publication. */
  ANALYTICS_GITHUB_TOKEN?: string;
  /** Bearer token Tomokichi Analytics presents to read /v1/analytics/catalog. Unset: the route does not exist. */
  ANALYTICS_CATALOG_TOKEN?: string;
  /**
   * Tomokichi Analytics base URL (https://analytics.tomokichidiary.com). When set
   * together with the Access service token, the analytics operations read from
   * it instead of D1; unset keeps the D1 implementation (the rollback switch).
   */
  ANALYTICS_BACKEND_URL?: string;
  /** Cloudflare Access service token for ANALYTICS_BACKEND_URL (secrets). */
  ANALYTICS_ACCESS_CLIENT_ID?: string;
  ANALYTICS_ACCESS_CLIENT_SECRET?: string;
  PUBLIC_MEDIA_URL?: string;
  PUBLIC_IMAGE_URL?: string;
  /** Temporarily close new uploads while verifying legacy originals. */
  MEDIA_UPLOADS_PAUSED?: string;
  PUBLIC_SITE_URL?: string;
  ALLOWED_ORIGINS?: string;
  /** Turnstile secret for the public contact form. Unset means the form is closed. */
  TURNSTILE_SECRET_KEY?: string;
  /** Optional comma-separated hostnames asserted by Turnstile for contact submissions. */
  TURNSTILE_EXPECTED_HOSTNAME?: string;
  /** Salt for the sender-address hash used to rate-limit the contact form. */
  IP_HASH_SALT?: string;
  /** The inquiry platform's `Intake` entrypoint: where a copy of each contact is kept. */
  INQUIRY?: IntakeBinding;
  /** Domain-scoped Resend key used for the contact-form notification email. */
  MAIL_API_KEY_TOMOKICHI_DIARY?: string;
  /** Resend email.sent webhook signing secret, never an API sending key. */
  RESEND_WEBHOOK_SECRET?: string;
  /** Sender address on the verified Resend domain. */
  CONTACT_MAIL_FROM?: string;
  /** The blog's inbox for contact-form notifications. */
  CONTACT_MAIL_TO?: string;
  /** One contact submission per sender per minute. Unset means the form refuses. */
  CONTACT_RATE_LIMITER?: RateLimit;
  /**
   * The inquiry platform's `ProjectOperator` entrypoint: this site's tickets,
   * for its admin. Unset means the inquiry screen says "not configured".
   */
  INQUIRY_OPERATOR?: ProjectOperatorApi;
  /** Salt used before anonymous like identities are persisted. */
  LIKE_HASH_SALT?: string;
  /**
   * Like and unlike presses per sender (salted IP hash) per minute, articles and
   * photos together. Unset means likes are not rate-limited.
   */
  LIKE_RATE_LIMITER?: RateLimit;
  /** Cloudflare Access team domain, e.g. `example.cloudflareaccess.com`. */
  ACCESS_TEAM_DOMAIN?: string;
  /** Audience tag of the Access application protecting the admin. */
  ACCESS_AUD?: string;
  /** Dedicated audience for the MCP consent pages; never accepted by the admin gate. */
  MCP_CONSENT_ACCESS_AUD?: string;
  /** Audit retention in days; the implementation enforces a minimum of 180 days. */
  /**
   * Bearer token for `GET /internal/status-probe`, shared only with the status
   * platform. Unset means the route does not exist (404).
   */
  STATUS_PROBE_TOKEN?: string;
  /** Six probes a minute; the status platform asks every ten minutes. */
  STATUS_PROBE_RATE_LIMITER?: RateLimit;
  /** Analytics reads per minute (admin and ChatGPT), to protect D1's daily allowance. */
  ANALYTICS_RATE_LIMITER?: RateLimit;
}
