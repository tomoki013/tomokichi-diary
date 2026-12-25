/** A stored UTC timestamp as the calendar day it was in Japan: "2026-12-25". */
export function japanDay(timestamp: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(timestamp));
}
