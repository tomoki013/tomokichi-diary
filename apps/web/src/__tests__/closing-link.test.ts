import { expect, it } from "vitest";
import { closesWithLinkTo } from "../lib/closing-link";

const isMenu = (href: string) => href === "./menu";

it("finds a card that closes the story, past an ad marker and a short note", () => {
  expect(closesWithLinkTo("本文。\n\n[メニュー](./menu)\n", isMenu)).toBe(true);
  expect(
    closesWithLinkTo(
      "本文。\n\n[メニュー](./menu)\n\n{{monetization:body-ad-b}}\n\n確認日の注記。",
      isMenu,
    ),
  ).toBe(true);
});

it("counts a list of sources by its names, and finds a card written as a list item", () => {
  const sources = `- [公式案内](https://example.com/${"a".repeat(200)})\n`.repeat(3);
  expect(
    closesWithLinkTo(`本文。\n\n[メニュー](./menu)\n\n## 参考資料\n\n${sources}`, isMenu),
  ).toBe(true);
  expect(closesWithLinkTo("本文。\n\n- [メニュー](./menu)\n", isMenu)).toBe(true);
});

it("ignores a card in the middle, a link in a sentence and another article", () => {
  expect(closesWithLinkTo(`[メニュー](./menu)\n\n${"長い本文。".repeat(100)}`, isMenu)).toBe(false);
  expect(closesWithLinkTo("くわしくは[メニュー](./menu)へ。", isMenu)).toBe(false);
  expect(closesWithLinkTo("本文。\n\n[店舗](./stores)", isMenu)).toBe(false);
});
