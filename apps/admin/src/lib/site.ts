/** The public site the admin publishes to. */
export const SITE_ORIGIN = "https://tomokichidiary.com";

/** The public address of a path on the site, e.g. `/posts/x` → `https://tomokichidiary.com/posts/x`. */
export const publicUrl = (path: string): string => new URL(path, SITE_ORIGIN).toString();
