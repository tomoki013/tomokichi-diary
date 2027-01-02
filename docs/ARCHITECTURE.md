# Architecture

Tomokichi Diary is a content system whose data, business rules and URLs do not
belong to any framework. Astro, Hono, Cloudflare, D1 and R2 are adapters around
a plain-TypeScript core.

## Where things stand (2026-11-15)

`tomokichidiary.com` is served by the Cloudflare Workers below. Article text is
canonical in production D1; media originals are in R2.

```mermaid
flowchart LR
  Admin["apps/admin (React SPA)"] -- "/api same-origin, Cloudflare Access" --> API["apps/api (Hono)"]
  API --> D1[(D1)]
  API --> R2[(R2 media)]
  D1 -- "content-release pull (Actions)" --> Export["export/ (build input; committed copy is a snapshot)"]
  Export -- "astro build" --> Web["apps/web (static assets Worker)"]
  Export -- "knowledge:catalog" --> Catalog["export/knowledge/catalog.json"]
  Catalog --> Web
  Catalog --> MCP["apps/mcp-server (/mcp)"]
  Reader((reader)) --> Web
  Reader -- "POST /v1/contact, /v1/likes" --> API
  API -- "INQUIRY binding (Intake)" --> Inquiry["inquiry-platform"]
  API -- "INQUIRY_OPERATOR binding (ProjectOperator)" --> Inquiry
  API -- "TICKET_DESK binding (ProjectConsole)" --> Tickets["ticket-platform"]
  Agent((AI agent)) --> MCP
  Agent -- "WebMCP tools on every page" --> Web
  Web -- "images" --> R2
```

## Applications

| Path              | What it is                    | Notes                                                                                                 |
| ----------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| `apps/web`        | Public site (Astro)           | Fully static, no client JavaScript                                                                    |
| `apps/admin`      | Admin UI (Vite + React)       | SPA; runs operations through the API                                                                  |
| `apps/api`        | Admin API (Hono, Workers)     | HTTP adapter; no business rules                                                                       |
| `apps/mcp-server` | MCP servers (Workers)         | Public read-only MCP + MCP App; private Operator and Analytics MCP built from the operation catalogue |
| `apps/chagee`     | CHAGEE guide (Astro, Workers) | Separate site, no database; ADR 0010                                                                  |

## The operation catalogue (ADR 0011)

Everything the owner can do is an operation in `packages/contracts/src/operations`:
its name, input validator, output type, kind (read / write / delete) and surface
(operator / analytics / admin-only). The API runs it at `POST /v1/admin/ops/<name>`
(`apps/api/src/ops`: one handler per operation, one place for the access policy and the
audit entry). The admin calls it by name; the Operator and Analytics MCP servers list the
operations of their surface as tools (`apps/mcp-server/src/tools.ts`) and call the same
route through a Service Binding. Deletes and the admin-only exceptions never become tools.

## Packages

| Package                | Responsibility                                                 |
| ---------------------- | -------------------------------------------------------------- |
| `packages/domain`      | Entities, value objects and rules. No framework imports.       |
| `packages/application` | Use cases, travel queries/projections and the ports they need. |
| `packages/contracts`   | Wire shapes, runtime validation, stable error codes.           |
| `packages/data`        | Row ↔ entity mapping, content snapshot, export format.         |
| `packages/seo`         | Metadata, JSON-LD, sitemap, RSS and robots — pure functions.   |

## Infrastructure

| Path                         | Responsibility                              |
| ---------------------------- | ------------------------------------------- |
| `infrastructure/database/d1` | SQL adapter, repositories, migration runner |
| `infrastructure/storage/r2`  | Object storage adapter, media URL resolver  |

## Dependency direction

```
apps/web ─┐
apps/admin├──▶ application ──▶ domain
apps/api ─┘         ▲              ▲
                    │              │
        infrastructure (implements the ports)
```

Nothing in `packages/` may import Astro, React, Hono, Vite or Cloudflare.
`scripts/check-boundaries.ts` enforces this and runs as part of CI.

## Travel knowledge

Article prose and reusable travel knowledge deliberately coexist. `TravelFact`,
`SourceReference`, `TravelRoute` and `ArticleKnowledge` live in the framework-free
domain; D1 is one persistence adapter and `export/knowledge/*.json` is the committed
build snapshot. Astro receives a resolved application view and never joins files or
decides whether evidence is firsthand.

The public web projects this data in three ways:

- lightweight answer, decision, experience, current-fact, route and caution blocks;
- `/knowledge/<article-slug>.json`, a protocol-neutral machine-readable projection.
- WebMCP tools on every page (article and fact search, opening a page), plus current context and
  heading navigation on articles. They read `/search-index.json` and `/knowledge/catalog.json`.

`export/knowledge/catalog.json` is the compact read model shared by WebMCP and the
public MCP Worker. The MCP endpoint is `/mcp`; `show_travel_evidence` progressively
enhances its normal text and structured result with an MCP App. None of these are a
second source of truth. Public delivery remains read-only.

The admin's Travel Knowledge panel writes through an application use case that
validates the whole graph. AI, when configured, can only create `candidate` facts;
the separate human review action is the only path that verifies firsthand facts.
Articles not yet migrated are listed in
`export/knowledge/migration-backlog.json` instead of being guessed into canonical data.

## API

Everything except `/health` is served under a version prefix:

```
api.tomokichidiary.com            public
  GET  /health                    unversioned — liveness, not a contract
  POST /v1/contact                Turnstile-protected; filed on the inquiry platform

admin.tomokichidiary.com          behind Cloudflare Access
  /                               the admin SPA (static assets)
  /api/*                          the same API, via a service binding
    /v1/admin/inquiry/*           this site's tickets on the inquiry platform,
                                  via the ProjectOperator service binding
```

Putting the API under the admin's own hostname is what makes the browser's
calls same-origin: one Access application covers both, the Access cookie rides
along on its own, and no shared secret has to live in the page. Neither Worker
exposes a workers.dev URL — that would sit outside Access.

The prefix exists because clients outlive the server they were built against:
the contact endpoint is baked into static HTML that sits in caches and
bookmarks, and the admin is deployed separately from the API.

## Media

Readers' browsers fetch every photo from the media domain — the R2 bucket behind
its custom domain, cached at the edge. No Worker and no D1 query sits on that
path, so the site, the API or D1 being down does not stop photos that are
already published (docs/MEDIA.md「配信経路」).

```
admin upload ──▶ API ──▶ R2 originals/…  +  D1 media_assets / article_media
                                   │
publish: content-release pull ──▶ export/ (slug URLs resolved to storage keys)
         + R2 originals ──▶ media/ ──▶ pnpm media:build ──▶ .cache/images (AVIF + WebP ladder)
                                   └──▶ astro build (picture/srcset) ──▶ check:media-delivery
                                   └──▶ pnpm media:sync (diff upload + origin verify) ──▶ R2 ──▶ media domain
```

Derivatives are content-addressed build artifacts: cached between builds, never
committed, and rebuildable from the originals. Legacy originals are also in
`media/images/` in Git; uploads from the admin exist only in R2 and are pulled
by the publish job. The previous site's `/images/...` URLs are redirected to the
media domain so nothing that linked to them breaks. `api…/v1/images/<slug>.<ext>`
stays as an alias for links already shared and for the admin; a published page
never uses it, and `check:media-delivery` fails the build if one does.

## How content reaches the public site

```
Admin / operator MCP ──▶ API ──▶ D1 ──▶ content-release pull ──▶ export/ ──▶ astro build ──▶ CDN
```

Production D1 is the source of truth. The `Publish content` workflow (and the
code deploy in `ci.yml`) pulls the published versions from D1 into `export/`
inside the Actions workspace and builds from that, so Astro never talks to D1
(ADR 0006). The `export/` committed to Git is only a snapshot for local
development and code CI; editing it does not change the live site.

### Diary notes

`kind = "note"` records use the article/revision, media, authorization, and
publication lifecycle, with `/notes/<slug>` as their canonical route. The
`/notes` index is a built-in static route. Notes have their own public index and
admin/API endpoints; the normal travel-article feed, search suggestions,
rankings, series, knowledge catalog, and public read-only MCP remain article-only.
Optional note-to-article links are stored in `note_related_articles` and copied
into the publication snapshot, so editing an unpublished relation does not
silently change the live site. Admin and the local Operator MCP use the same
authenticated `/v1/admin/notes` API and publication checks.

The local Operator MCP is a developer-side stdio process, not the public MCP
Worker. Updating its tools requires restarting that local process; deploying the
API and Admin is still required for those tools to reach the production content.

## URLs

URLs are their own table. Pages are generated by iterating the route table
(`apps/web/src/pages/[...route].astro`), so a route without a page — or a page
without a route — fails CI. Redirects are emitted to `_redirects` from the same
data. See [ADR 0002](adr/0002-route-independent-from-slug.md).

## Commands

| Command                  | What it does                                                     |
| ------------------------ | ---------------------------------------------------------------- |
| `pnpm run ci`            | The whole pipeline. Identical locally and in CI.                 |
| `pnpm diagnostics`       | Small snapshot of runtime, schema, content counts and CI status. |
| `pnpm build`             | Builds every app.                                                |
| `pnpm export:data`       | Writes the local database to `export/` (local snapshot only).    |
| `pnpm export:published`  | Copies production's published content to `.data/` (reads only).  |
| `pnpm check:routes`      | Previous-site URLs still resolve; route/page parity.             |
| `pnpm check:seo`         | Title, description, canonical, h1, JSON-LD, sitemap, noindex.    |
| `pnpm check:links`       | Internal links and images resolve.                               |
| `pnpm check:knowledge`   | Evidence invariants and every knowledge graph reference.         |
| `pnpm knowledge:catalog` | Rebuilds the WebMCP/MCP read model from the committed export.    |
| `pnpm knowledge:backlog` | Lists every published article still requiring human migration.   |
| `pnpm db:restore-local`  | Rebuilds `.data/tomokichi.db` from the committed export.         |
| `pnpm perf`              | Lighthouse budget over representative pages.                     |

`pnpm ci` is a built-in pnpm command (a clean install), so always use
`pnpm run ci`.

## Deployment

Four Workers for the blog, no Pages, plus the separate CHAGEE guide Worker:

| Worker                  | What it serves                                                                    |
| ----------------------- | --------------------------------------------------------------------------------- |
| `tomokichi-diary-web`   | The public site as static assets — no `main`, so no Worker invocation per request |
| `tomokichi-diary-admin` | The admin SPA as static assets                                                    |
| `tomokichi-diary-api`   | The Hono API, bound to D1 and R2                                                  |
| `tomokichi-diary-mcp`   | Public read-only MCP server and evidence App                                      |
| `chagee-guide`          | The CHAGEE guide at `chagee.tomokichidiary.com` (no database, see ADR 0010)       |

`_redirects` and `_headers` are emitted into the build output from the route
table, so redirects stay data rather than configuration.

Article changes are made in D1 (admin or operator MCP) and published from there;
`pnpm db:seed` is only for restoring or a batch edit made to `export/` first
([OPERATIONS.md](OPERATIONS.md#editing-content-without-the-admin)).

A push to `main` that passes CI is deployed by the `Deploy` job in the same
workflow, running the release runbook in
[OPERATIONS.md](OPERATIONS.md#releasing). Its Cloudflare token lives only in
the GitHub `production` environment, so pull request runs cannot read it.

A release ships in a fixed order:

```
media:sync → db:migrate → deploy:api → deploy:mcp → deploy:web → deploy:admin → verify:live
```

Migrations therefore land while the previous API is still serving traffic.
**Every migration must be expand/contract** — see the rule in
[OPERATIONS.md](OPERATIONS.md#db_migration_failed).

## Analytics

収集・集計・分析は別リポジトリの Tomokichi Analytics（GCP）。このリポジトリは計測の送信、記事カタログ（`GET /v1/analytics/catalog`）、管理画面と MCP からの転送だけを持つ。詳しくは [analytics.md](analytics.md)。公開content export、記事公開CI、R2メディア、CHAGEEサイトとは独立。

現状の訂正: GA4はBaseLayoutから本番hostnameでgtagを遅延ロードしている。配信ビルドはcontent-releaseでD1の公開版を一時exportへpullする（Astro自身はD1を読まない）。この文書冒頭の「JSなし」「Git exportだけ」「切替前」は古い説明であり、現行手順はADMIN.mdとOPERATIONS.mdを参照。

## Monetization

Monetization drafts, affiliate offers and article-specific placement experiments use
existing D1 repository ports and authenticated admin routes. Article publication
freezes an allowlisted configuration in `publication_metadata`; public export and
Web builds validate it again. AdSense remains one ad per variant across multiple
article experiments. Affiliate publication defaults off and requires checked,
explicitly approved offers, site opt-in and article placement settings. Only public
presentation fields and validated tracking links enter the published snapshot;
private offer IDs, notes and unapproved data stay private. Referenced articles become
unpublished drafts atomically when an offer or affiliate site policy changes.
Static delivery still requires publishing those articles and completing deployment.
See [monetization-phase2.md](features/monetization-phase2.md) and
[affiliate-release.md](features/affiliate-release.md) for operation and rollback.
