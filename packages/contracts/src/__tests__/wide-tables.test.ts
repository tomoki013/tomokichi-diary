import { expect, it } from "vitest";
import { renderArticleMarkdown } from "../article-markdown";

const table = (columns: number) =>
  [
    `|${" 料金 |".repeat(columns)}`,
    `|${"---|".repeat(columns)}`,
    `|${" €5 |".repeat(columns)}`,
  ].join("\n");

it("puts a table of four columns or more in its own scrolling box", () => {
  const html = renderArticleMarkdown(`${table(3)}\n\n間の文。\n\n${table(4)}`);
  expect(html.match(/class="table-scroll"/g)).toHaveLength(1);
  expect(html.indexOf("table-scroll")).toBeGreaterThan(html.indexOf("間の文"));
  expect(html).toMatch(/<\/table><\/div>/);
});
