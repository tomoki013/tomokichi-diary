import type { AppContext } from "@tomokichi/application";
import { systemClock, uuidV7Generator } from "@tomokichi/application";
import { createRepositories, fromD1 } from "@tomokichi/infra-d1";
import { createMediaUrlResolver, createR2Storage } from "@tomokichi/infra-r2";
import type { Env } from "./env.js";
import { createLogger } from "./logging.js";
import { createContactOutbox } from "./contact-outbox.js";
import { createInquiryInbox } from "./inquiry.js";
import { createOperatorNotices } from "./operator-notices.js";

/** Composition root: bindings in, ports out. Assembled once per request. */
export function createContext(env: Env, requestId: string): AppContext {
  const repos = createRepositories(fromD1(env.DB));
  return {
    repos,
    clock: systemClock,
    ids: uuidV7Generator,
    logger: createLogger(requestId),
    storage: createR2Storage(env.MEDIA),
    mediaUrls: createMediaUrlResolver(env.PUBLIC_MEDIA_URL ?? "https://media.tomokichidiary.com"),

    ...(env.INQUIRY ? { inquiry: createInquiryInbox(env.INQUIRY) } : {}),
    ...(env.CONTACT_OUTBOX_KEY && env.CONTACT_RETRY
      ? {
          contactOutbox: createContactOutbox(
            repos.contactOutbox,
            env.CONTACT_OUTBOX_KEY,
            env.CONTACT_RETRY,
          ),
        }
      : {}),
    ...(env.NOTIFICATION_HUB
      ? { operatorNotices: createOperatorNotices(env.NOTIFICATION_HUB) }
      : {}),
  };
}
