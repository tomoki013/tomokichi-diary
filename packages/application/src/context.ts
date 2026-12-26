import type { Clock } from "./ports/clock.js";
import type { IdGenerator } from "./ports/id-generator.js";
import type { Logger } from "./ports/logger.js";
import type { MediaUrlResolver, ObjectStorage } from "./ports/storage.js";
import type { Repositories } from "./ports/repositories.js";
import type { AnalyticsPort } from "./ports/analytics.js";
import type { ContactInbox, ContactOutbox, OperatorNotices } from "./ports/inquiry.js";

/** Assembled once per request (API) or per build (site generation). */
export interface AppContext {
  readonly repos: Repositories;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly logger: Logger;
  readonly storage: ObjectStorage;
  readonly mediaUrls: MediaUrlResolver;
  /** Optional so the domain flow never depends on a tracking vendor being available. */
  readonly analytics?: AnalyticsPort;
  /** Absent where the inquiry platform is not bound. */
  readonly inquiry?: ContactInbox;
  /** Absent without its encryption key: a message the platform refuses is then not accepted. */
  readonly contactOutbox?: ContactOutbox;
  /** Absent where the notification hub is not bound. */
  readonly operatorNotices?: OperatorNotices;
  /**
   * Lets work finish after the response has gone out. Absent where there is
   * no response to outlive (builds, tests without one); work that would have
   * been handed over is then awaited in place.
   */
  readonly defer?: (task: Promise<unknown>) => void;
}
