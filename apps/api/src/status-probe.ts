import type { ProjectOperatorClient } from "@inquiry-platform/sdk";

/**
 * What the status platform (tomokichi-status) may learn about the contact
 * pipeline, read-only. Contract: tomokichi-status `docs/adr/0001-product-status-probe.md`.
 *
 * Nothing here creates a ticket, sends mail or writes to the database. The
 * answer carries states and two numbers — never ticket contents, addresses,
 * error text or which hosts are involved.
 */

export type ProbeState = "UP" | "DOWN" | "DEGRADED" | "UNKNOWN";

export interface StatusProbeResult {
  schema_version: 1;
  checked_at: string;
  checks: {
    inquiry_core: { state: ProbeState };
    mail_delivery: {
      state: ProbeState;
      failed: number | null;
      oldest_queued_seconds: number | null;
    };
    turnstile: { state: ProbeState; configured: boolean };
  };
}

/** Each platform call gets this long; the whole probe stays well under 5 s. */
export const CALL_TIMEOUT_MS = 2_000;
/** A failed job stays in the list for good; only a recent one says something about now. */
const FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Delivery is retried after 1, 2, 4… minutes, so a job this old is stuck. */
const STUCK_QUEUE_SECONDS = 30 * 60;

const TIMEOUT = Symbol("timeout");

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<typeof TIMEOUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMEOUT), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function inquiryCore(operator: ProjectOperatorClient | null): Promise<ProbeState> {
  if (!operator) return "UNKNOWN";
  try {
    const result = await withTimeout(operator.project(), CALL_TIMEOUT_MS);
    if (result === TIMEOUT) return "DOWN";
    return result.ok ? "UP" : "DOWN";
  } catch {
    return "DOWN";
  }
}

type MailDelivery = StatusProbeResult["checks"]["mail_delivery"];

/**
 * Whether the platform's deliveries for this site get through: the same rule as
 * Zakkary's probe. No answer is UNKNOWN, never "fine", and never an outage of
 * the mail itself; `inquiry_core` reports the platform.
 */
async function mailDelivery(
  operator: ProjectOperatorClient | null,
  now: number,
): Promise<MailDelivery> {
  const unknown: MailDelivery = { state: "UNKNOWN", failed: null, oldest_queued_seconds: null };
  if (!operator) return unknown;
  try {
    const result = await withTimeout(operator.listDeliveryJobs(), CALL_TIMEOUT_MS);
    if (result === TIMEOUT || !result.ok) return unknown;
    const { items, total } = result.value;
    const failed = items.filter(
      (job) => job.state === "failed" && now - Date.parse(job.updatedAt) <= FAILURE_WINDOW_MS,
    ).length;
    const waiting = items
      .filter((job) => job.state === "queued" || job.state === "running")
      .map((job) => Math.max(0, Math.floor((now - Date.parse(job.createdAt)) / 1000)))
      .filter(Number.isFinite);
    const oldest = Math.max(0, ...waiting);
    const troubled = failed > 0 || oldest >= STUCK_QUEUE_SECONDS;
    // The list is cut at 100 jobs; the rest may hold the trouble it does not show.
    if (!troubled && total > items.length) return unknown;
    return { state: troubled ? "DEGRADED" : "UP", failed, oldest_queued_seconds: oldest };
  } catch {
    return unknown;
  }
}

export async function runStatusProbe(input: {
  operator: ProjectOperatorClient | null;
  turnstileSecret: string | undefined;
  now: number;
}): Promise<StatusProbeResult> {
  const [core, mail] = await Promise.all([
    inquiryCore(input.operator),
    mailDelivery(input.operator, input.now),
  ]);
  // Without its secret the contact form refuses every submission
  // (`routes/contact.ts`), so an unset secret is an outage, not "off".
  const configured = Boolean(input.turnstileSecret?.trim());
  return {
    schema_version: 1,
    checked_at: new Date(input.now).toISOString(),
    checks: {
      inquiry_core: { state: core },
      mail_delivery: mail,
      turnstile: { state: configured ? "UP" : "DOWN", configured },
    },
  };
}
