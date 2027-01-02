/** What every page of the public site must be sent with. HSTS is set on the zone, not here. */
const REQUIRED = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
} as const;

/** The required headers that a `_headers` file does not set on `/*`. */
export function missingSecurityHeaders(file: string): string[] {
  const sent = new Map<string, string>();
  let everyPath = false;
  for (const line of file.split("\n")) {
    if (/^\S/.test(line)) everyPath = line.trim() === "/*";
    else if (everyPath && line.includes(":")) {
      const colon = line.indexOf(":");
      sent.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
    }
  }
  return Object.entries(REQUIRED)
    .filter(([name, value]) => sent.get(name.toLowerCase()) !== value)
    .map(([name]) => name);
}
