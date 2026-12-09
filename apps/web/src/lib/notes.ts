/**
 * Small pieces the diary-note pages share: Japanese dates in the site's own
 * time zone, a readable excerpt, and month groups for the index.
 */

const TIME_ZONE = "Asia/Tokyo";
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;

export interface NoteDate {
  /** `2026-12-09`, for `<time datetime>`. */
  iso: string;
  year: number;
  month: number;
  day: number;
  /** 「水」 */
  weekday: string;
  /** 「2026年12月9日（水）」 */
  long: string;
}

/** A UTC timestamp as the calendar day it was in Japan. */
export function noteDate(timestamp: string): NoteDate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const year = value("year");
  const month = value("month");
  const day = value("day");
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]!;
  return {
    iso: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    year,
    month,
    day,
    weekday,
    long: `${year}年${month}月${day}日（${weekday}）`,
  };
}

/**
 * The opening of a note for the index. A note's stored summary is often the
 * whole body run together (URLs and all), so it is cut at a sentence end
 * near `max` characters rather than shown whole.
 */
export function noteExcerpt(text: string | null | undefined, max = 110): string {
  const plain = (text ?? "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= max) return plain;
  const head = plain.slice(0, max);
  const stop = Math.max(head.lastIndexOf("。"), head.lastIndexOf("！"), head.lastIndexOf("？"));
  return stop >= max * 0.5 ? head.slice(0, stop + 1) : `${head.replace(/[、,\s]+$/, "")}…`;
}

export interface MonthGroup<T> {
  /** `2026-12` */
  key: string;
  /** 「2026年12月」 */
  label: string;
  items: T[];
}

/** Notes, newest first, in the months they were written. */
export function groupByMonth<T>(
  items: readonly T[],
  dateOf: (item: T) => NoteDate,
): MonthGroup<T>[] {
  const groups: MonthGroup<T>[] = [];
  for (const item of items) {
    const date = dateOf(item);
    const key = date.iso.slice(0, 7);
    let group = groups.at(-1);
    if (group?.key !== key) {
      group = { key, label: `${date.year}年${date.month}月`, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}
