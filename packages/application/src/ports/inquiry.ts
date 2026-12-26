import type { ContactLane, ContactSubmission } from "@tomokichi/domain";

export interface ContactFiling extends ContactSubmission {
  /** Unique per submission, so a retried hand-off cannot open a second ticket. */
  readonly idempotencyKey: string;
  /** How the message is handled; decides where it is filed. */
  readonly lane: ContactLane;
}

/** What the platform gave the message: its ticket, as the admin finds it. */
export interface ContactFiled {
  /** e.g. `TK-000123`; null while the platform holds the message and files it later. */
  readonly ticketNumber: string | null;
}

/**
 * Where a reader's message is kept, worked and answered: the shared inquiry
 * platform, through this site's admin. The blog does not store messages
 * itself; it validates them and hands them over.
 */
export interface ContactInbox {
  /** Resolves to null when the platform refused or could not be reached. Never throws. */
  file(filing: ContactFiling): Promise<ContactFiled | null>;
}
