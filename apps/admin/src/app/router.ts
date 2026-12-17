import { useEffect, useState } from "react";

/**
 * Hash routing: the admin is static files behind a single-page fallback, and
 * a hash keeps every screen addressable without a router dependency.
 */
export type Route =
  | { name: "articles"; filter: string | null }
  | { name: "article"; id: string }
  | { name: "new-article"; kind: "article" | "page" }
  | { name: "notes" }
  | { name: "note"; id: string }
  | { name: "media" }
  | { name: "knowledge" }
  | { name: "affiliate" }
  | { name: "inquiries" }
  | { name: "inquiry"; id: string }
  | { name: "inquiry-settings" }
  | { name: "external-mail" }
  | { name: "new-mail" }
  | { name: "connections" }
  | { name: "more" }
  | { name: "not-found"; path: string };

export function parseRoute(hash: string): Route {
  const [rawPath = "", query = ""] = hash.replace(/^#/, "").split("?");
  const path = rawPath.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(query);
  const [first, second, third, ...rest] = path.split("/").filter(Boolean).map(decodeURIComponent);
  const one = (route: Route): Route => (second ? { name: "not-found", path } : route);
  if (rest.length > 0 || third) return { name: "not-found", path };
  switch (first) {
    case undefined:
      return { name: "articles", filter: params.get("filter") };
    case "articles":
      if (second === "new")
        return { name: "new-article", kind: params.get("kind") === "page" ? "page" : "article" };
      return second
        ? { name: "article", id: second }
        : { name: "articles", filter: params.get("filter") };
    case "notes":
      return second ? { name: "note", id: second } : { name: "notes" };
    case "inquiries":
      if (second === "mail") return { name: "external-mail" };
      if (second === "new") return { name: "new-mail" };
      if (second === "settings") return { name: "inquiry-settings" };
      return second ? { name: "inquiry", id: second } : { name: "inquiries" };
    case "media":
    case "knowledge":
    case "affiliate":
    case "connections":
    case "more":
      return one({ name: first } as Route);
    default:
      return { name: "not-found", path };
  }
}

const enc = encodeURIComponent;
export const href = {
  articles: (filter?: string) => (filter ? `#/articles?filter=${enc(filter)}` : "#/articles"),
  article: (id: string) => `#/articles/${enc(id)}`,
  newArticle: (kind: "article" | "page" = "article") =>
    kind === "page" ? "#/articles/new?kind=page" : "#/articles/new",
  notes: () => "#/notes",
  note: (id: string) => `#/notes/${enc(id)}`,
  media: () => "#/media",
  knowledge: () => "#/knowledge",
  affiliate: () => "#/affiliate",
  inquiries: () => "#/inquiries",
  inquiry: (id: string) => `#/inquiries/${enc(id)}`,
  externalMail: () => "#/inquiries/mail",
  newMail: () => "#/inquiries/new",
  inquirySettings: () => "#/inquiries/settings",
  connections: () => "#/connections",
  more: () => "#/more",
};

/** The five places on the phone's bottom bar; the few remaining screens are under "その他". */
export type Section = "articles" | "notes" | "media" | "inquiries" | "more";
export function sectionOf(route: Route): Section {
  switch (route.name) {
    case "articles":
    case "article":
    case "new-article":
      return "articles";
    case "notes":
    case "note":
      return "notes";
    case "media":
      return "media";
    case "inquiries":
    case "inquiry":
    case "inquiry-settings":
    case "external-mail":
    case "new-mail":
      return "inquiries";
    default:
      return "more";
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(globalThis.location.hash));
  useEffect(() => {
    const update = () => {
      setRoute(parseRoute(globalThis.location.hash));
      globalThis.scrollTo?.(0, 0);
    };
    globalThis.addEventListener("hashchange", update);
    return () => globalThis.removeEventListener("hashchange", update);
  }, []);
  return route;
}

export function go(target: string): void {
  globalThis.location.hash = target.replace(/^#/, "");
}
