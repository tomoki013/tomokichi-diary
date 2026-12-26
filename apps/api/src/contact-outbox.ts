import type { ContactFiling, ContactOutbox, ContactOutboxRepository } from "@tomokichi/application";
import { systemClock } from "@tomokichi/application";

/** The part of the `ContactRetry` namespace a submission needs. */
export interface ContactRetryNamespace {
  getByName(name: string): { wake(): Promise<void> };
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

function importKey(key: string): Promise<CryptoKey> {
  const bytes = fromBase64(key.trim());
  if (bytes.length !== 32) throw new Error("CONTACT_OUTBOX_KEY must be 32 bytes in base64");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

// The id is authenticated too, so one row's message cannot be passed off as another's.
const parameters = (iv: Uint8Array<ArrayBuffer>, id: string) => ({
  name: "AES-GCM",
  iv,
  additionalData: new TextEncoder().encode(`contact_outbox:${id}`),
});

async function seal(key: string, filing: ContactFiling): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    parameters(iv, filing.idempotencyKey),
    await importKey(key),
    new TextEncoder().encode(JSON.stringify(filing)),
  );
  return `v1.${toBase64(iv)}.${toBase64(new Uint8Array(sealed))}`;
}

async function open(key: string, id: string, sealed: string): Promise<ContactFiling> {
  const [version, iv, data] = sealed.split(".");
  if (version !== "v1" || !iv || !data) throw new Error("Unknown sealed contact");
  const opened = await crypto.subtle.decrypt(
    parameters(fromBase64(iv), id),
    await importKey(key),
    fromBase64(data),
  );
  return JSON.parse(new TextDecoder().decode(opened)) as ContactFiling;
}

/** Keeps contacts in D1, encrypted, and has `ContactRetry` look at them soon. */
export function createContactOutbox(
  rows: ContactOutboxRepository,
  key: string,
  retry: ContactRetryNamespace,
): ContactOutbox {
  return {
    add: async (filing) => {
      try {
        // The alarm goes first: a stored message always has a run coming.
        await retry.getByName("contacts").wake();
        await rows.add({
          id: filing.idempotencyKey,
          sealed: await seal(key, filing),
          createdAt: systemClock.now(),
        });
        return true;
      } catch {
        // The caller logs it; an error text could carry what was being stored.
        return false;
      }
    },
    waiting: async (limit) =>
      Promise.all(
        (await rows.list(limit)).map(async ({ id, sealed, createdAt }) => ({
          id,
          createdAt,
          filing: await open(key, id, sealed).catch(() => null),
        })),
      ),
    remove: (id) => rows.remove(id),
  };
}
