import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./app.js";

/**
 * How an operation ended, for the status platform (tomokichi-status,
 * docs/adr/0002). Fixed names and a duration only: never an id, an address,
 * what was written or an error's text. Without the binding nothing is written.
 */
export interface SignalDataset {
  writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void;
}
/** `rejected` is the reader's own mistake or a limit; `failed` is ours. */
export type SignalOutcome = "ok" | "rejected" | "failed";

const SERVICE = "tomokichi-diary-api";

export function recordSignal(
  dataset: SignalDataset | undefined,
  operation: "contact" | "like",
  outcome: SignalOutcome,
  durationMs: number,
): void {
  try {
    dataset?.writeDataPoint({
      indexes: [SERVICE],
      blobs: [operation, outcome, ""],
      doubles: [Math.round(durationMs)],
    });
  } catch {
    // Measuring must never change what is measured.
  }
}

/** Counts a press of like by the status it was answered with. */
export const countLike: MiddlewareHandler<AppEnv> = async (c, next) => {
  const startedAt = performance.now();
  await next();
  const { status } = c.res;
  recordSignal(
    c.env.SIGNALS,
    "like",
    status >= 500 ? "failed" : status >= 400 ? "rejected" : "ok",
    performance.now() - startedAt,
  );
};
