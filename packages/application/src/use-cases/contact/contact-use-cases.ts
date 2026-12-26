import {
  err,
  findContactTopic,
  ok,
  validateContactSubmission,
  type ContactMessage,
  type ContactMessageId,
  type ContactMessageStatus,
  type ContactSubmission,
  type Result,
} from "@tomokichi/domain";
import type { AppContext } from "../../context.js";
import type { ContactFiling } from "../../ports/inquiry.js";

export interface ContactInput extends ContactSubmission {
  readonly idempotencyKey: string;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * A new message is filed on the shared inquiry platform, where it is worked and
 * answered from this site's admin, and which tells the owner it arrived.
 *
 * It is stored here first, encrypted, and removed once the platform has it. If
 * the platform cannot take it, `retryContacts` files it later, so the reader
 * is refused only when the message could be neither filed nor stored.
 *
 * `subject` is the topic the reader picked (its key, or its label from an
 * older page); it is filed under the topic's label and lane.
 */
export async function submitContactMessage(
  ctx: AppContext,
  input: ContactInput,
): Promise<Result<null>> {
  const errors = validateContactSubmission(input);
  if (errors.length > 0) return err<null>(...errors);
  const topic = findContactTopic(input.subject);
  if (!topic) {
    return err<null>({
      code: "API_VALIDATION_FAILED",
      message: "お問い合わせの種類を選んでください",
      field: "subject",
    });
  }

  const filing: ContactFiling = {
    idempotencyKey: input.idempotencyKey,
    lane: topic.lane,
    name: input.name.trim(),
    email: input.email.trim(),
    subject: topic.label,
    body: input.body.trim(),
  };
  // None of these throw; an unbound one counts as failed.
  const stored = ctx.contactOutbox ? await ctx.contactOutbox.add(filing) : false;
  if (!stored) ctx.logger.error("contact.not_stored", { code: "API_INTERNAL" });
  const filed = ctx.inquiry ? await ctx.inquiry.file(filing) : null;
  if (!filed) ctx.logger.error("contact.not_filed", { code: "API_INTERNAL" });
  if (!stored && !filed) {
    return err<null>({ code: "API_INTERNAL", message: "お問い合わせを受け付けられませんでした" });
  }
  // A copy that stays behind is only filed again, under the same key.
  if (stored && filed) {
    await ctx.contactOutbox?.remove(filing.idempotencyKey).catch(() => undefined);
  }

  ctx.logger.info("contact.accepted", { stored, filed: filed !== null, lane: topic.lane });
  return ok(null);
}

/**
 * Files what is still waiting, and tells the owner while something is.
 * Returns how long to wait before the next run, or null when nothing is left.
 */
export async function retryContacts(ctx: AppContext): Promise<number | null> {
  if (!ctx.contactOutbox) return null;
  const waiting = await ctx.contactOutbox.waiting(20);
  let oldest: (typeof waiting)[number] | undefined;
  for (const contact of waiting) {
    const filed = contact.filing && ctx.inquiry ? await ctx.inquiry.file(contact.filing) : null;
    if (filed) {
      await ctx.contactOutbox.remove(contact.id);
      ctx.logger.info("contact.filed_later", { filed: true });
      continue;
    }
    if (!contact.filing) ctx.logger.error("contact.unreadable", { code: "API_INTERNAL" });
    oldest ??= contact;
  }
  // A full page may have more behind it.
  if (!oldest) return waiting.length < 20 ? null : MINUTE_MS;

  const age = Date.parse(ctx.clock.now()) - Date.parse(oldest.createdAt);
  // Still being submitted, or its first retry is about to come.
  if (age < MINUTE_MS) return MINUTE_MS;
  // One notice at first and one a day after that: the hub drops a repeated id.
  const day = Math.floor(age / DAY_MS);
  const told = await ctx.operatorNotices?.publish({
    id: `contact-waiting-${oldest.id}-${day}`,
    kind: "contact.waiting",
    title: "登録待ちのお問い合わせがあります",
    body: [
      "お問い合わせ基盤に登録できなかったお問い合わせを、日記側に暗号化して保存しています。",
      "自動で登録し直します。登録できると、いつもの新着のお知らせが届きます。",
      ...(day > 0
        ? [`${day}日以上登録できていません。お問い合わせ基盤と日記APIのログを確認してください。`]
        : []),
    ].join("\n"),
    requiresAction: day > 0,
  });
  if (!told) ctx.logger.error("contact.waiting_not_announced", { code: "API_INTERNAL" });
  return told && age >= HOUR_MS ? 30 * MINUTE_MS : 5 * MINUTE_MS;
}

export function listContactMessages(
  ctx: AppContext,
  limit = 100,
): Promise<readonly ContactMessage[]> {
  return ctx.repos.contactMessages.list(limit);
}

export async function setContactMessageStatus(
  ctx: AppContext,
  id: ContactMessageId,
  status: ContactMessageStatus,
): Promise<Result<null>> {
  await ctx.repos.contactMessages.setStatus(id, status);
  return ok(null);
}

export function countUnreadContactMessages(ctx: AppContext): Promise<number> {
  return ctx.repos.contactMessages.countUnread();
}
