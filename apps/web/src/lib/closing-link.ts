/** Text this short after a link still reads as the end of the article. */
const CLOSING_TEXT = 300;

/** Link addresses are not text: a list of sources is long only in Markdown. */
const visibleLength = (markdown: string) =>
  markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/\s/g, "").length;

/**
 * Whether the story closes with a card to this article. The card right below
 * the story would only repeat it, picture and all.
 */
export function closesWithLinkTo(markdown: string, isTarget: (href: string) => boolean): boolean {
  const body = markdown.replace(/\{\{monetization:[^}\n]*\}\}/g, "");
  return [...body.matchAll(/^(?:[-*+] +)?\[[^\]\n]+\]\(([^)\s]+)\)[ \t]*$/gm)].some(
    (match) =>
      isTarget(match[1]!) &&
      visibleLength(body.slice(match.index + match[0].length)) <= CLOSING_TEXT,
  );
}
