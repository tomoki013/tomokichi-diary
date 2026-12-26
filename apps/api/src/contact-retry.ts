import { DurableObject } from "cloudflare:workers";
import { retryContacts } from "@tomokichi/application";
import { generateId } from "@tomokichi/domain";
import { createContext } from "./context.js";
import type { Env } from "./env.js";

const FIRST_RETRY_MS = 60_000;
const AFTER_ERROR_MS = 5 * 60_000;

/**
 * One instance whose alarm files the contacts the inquiry platform could not
 * take. It holds no data: the messages are in D1 (`contact_outbox`). An alarm
 * needs no cron trigger, and none is set while nothing is waiting.
 */
export class ContactRetry extends DurableObject<Env> {
  /** Makes sure a run comes within a minute. */
  async wake(): Promise<void> {
    await this.schedule(FIRST_RETRY_MS);
  }

  override async alarm(): Promise<void> {
    const ctx = createContext(this.env, generateId());
    let wait: number | null;
    try {
      wait = await retryContacts(ctx);
    } catch (error) {
      // Thrown on, the platform would give up after a few attempts.
      ctx.logger.error("contact.retry_failed", {
        code: "API_INTERNAL",
        message: error instanceof Error ? error.name : "unknown",
      });
      wait = AFTER_ERROR_MS;
    }
    if (wait !== null) await this.schedule(wait);
  }

  /** Never puts off a run that is already coming sooner. */
  private async schedule(wait: number): Promise<void> {
    const at = Date.now() + wait;
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > at) await this.ctx.storage.setAlarm(at);
  }
}
