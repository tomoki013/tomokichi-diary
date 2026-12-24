import type { Route } from "@tomokichi/domain";
import { describe, expect, it } from "vitest";
import { legacyPathRedirects } from "../legacy-paths.js";

const route = (path: string, redirectTo: string | null = null) =>
  ({ path, redirectTo, targetType: redirectTo ? "redirect" : "article" }) as unknown as Route;

describe("legacyPathRedirects", () => {
  it("sends an old mixed-case address to its article", () => {
    expect(legacyPathRedirects([route("/posts/howtoget-mirador-del-valle")])).toEqual([
      "/posts/Howtoget-Mirador-del-Valle /posts/howtoget-mirador-del-valle 301",
    ]);
  });

  it("goes straight to where a moved article is now", () => {
    expect(legacyPathRedirects([route("/posts/wat-arun", "/posts/wat-arun-2")])).toEqual([
      "/posts/Wat-Arun /posts/wat-arun-2 301",
    ]);
  });

  it("sends both spellings of a renamed article to the new slug", () => {
    expect(legacyPathRedirects([route("/posts/ashumina-pilgrimage-in-spain")])).toEqual([
      "/posts/AshuminaPilgrimage-in-Spain /posts/ashumina-pilgrimage-in-spain 301",
      "/posts/ashuminapilgrimage-in-spain /posts/ashumina-pilgrimage-in-spain 301",
    ]);
  });

  it("writes nothing for an article that is not published", () => {
    expect(legacyPathRedirects([])).toEqual([]);
  });

  it("leaves an address alone once a route serves it", () => {
    expect(
      legacyPathRedirects([route("/posts/france1"), route("/posts/France1", "/posts/x")]),
    ).toEqual([]);
  });
});
