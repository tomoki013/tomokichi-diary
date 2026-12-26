import type { ContactLane, ContactSubmission, Instant } from "@tomokichi/domain";

export interface ContactFiling extends ContactSubmission {
  /** Unique per submission, so a retried hand-off cannot open a second ticket. */
  readonly idempotencyKey: string;
  /** How the message is handled; decides where it is filed. */
  readonly lane: ContactLane;
}

/** What the platform gave the message: its ticket, as the admin finds it. */
export interface ContactFiled {
  /** e.g. `TK-000123`; null when the platform numbers it later. */
  readonly ticketNumber: string | null;
}

/**
 * Where a reader's message is kept, worked and answered: the shared inquiry
 * platform, through this site's admin. The blog keeps a message only until the
 * platform has it (`ContactOutbox`).
 */
export interface ContactInbox {
  /** Resolves to null when the platform refused or could not be reached. Never throws. */
  file(filing: ContactFiling): Promise<ContactFiled | null>;
}

export interface WaitingContact {
  readonly id: string;
  readonly createdAt: Instant;
  /** Null when it cannot be decrypted (the key was changed). The row is kept. */
  readonly filing: ContactFiling | null;
}

/** The blog's own encrypted copy of a message the platform does not have yet. */
export interface ContactOutbox {
  /**
   * Stores the message and makes sure `retryContacts` runs soon. Resolves to
   * false when it could not be stored. Never throws.
   */
  add(filing: ContactFiling): Promise<boolean>;
  /** Oldest first. */
  waiting(limit: number): Promise<readonly WaitingContact[]>;
  remove(id: string): Promise<void>;
}

export interface OperatorNotice {
  /** The notification hub delivers one notice per id, however often it is sent. */
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  /** Never a reader's name, address or message. */
  readonly body: string;
  readonly requiresAction: boolean;
}

/** The shared notification hub: the only way this site reaches its owner. */
export interface OperatorNotices {
  /** Resolves to false when the hub did not take it. Never throws. */
  publish(notice: OperatorNotice): Promise<boolean>;
}
