# Data model

Data describes meaning, never presentation. No table stores a component name, a
CSS class or a rendered fragment.

```mermaid
erDiagram
    ARTICLE ||--o{ ARTICLE_REVISION : "has"
    ARTICLE_REVISION ||--o{ ARTICLE_EMBED : "has"
    ARTICLE ||--o{ ARTICLE_MEDIA : "uses"
    MEDIA_ASSET ||--o{ ARTICLE_MEDIA : "used as"
    ARTICLE ||--o{ ARTICLE_LOCATION : "about"
    LOCATION ||--o{ ARTICLE_LOCATION : "subject of"
    LOCATION ||--o{ LOCATION_NAME : "named in"
    LOCATION ||--o{ LOCATION : "parent of"
    LOCATION ||--o{ PLACE : "contains"
    ARTICLE ||--o{ ARTICLE_PLACE : "about"
    PLACE ||--o{ ARTICLE_PLACE : "subject of"
    ARTICLE ||--o{ ARTICLE_CATEGORY : "filed under"
    ARTICLE ||--o{ ARTICLE_TAG : "tagged"
    ARTICLE ||--o{ ARTICLE_COLLECTION : "member of"
    COLLECTION ||--o{ ARTICLE_COLLECTION : "contains"
    ROUTE }o--|| ARTICLE : "addresses"
    AUTHOR ||--o{ ARTICLE : "wrote"
    ARTICLE ||--o| ARTICLE_KNOWLEDGE : "projects"
    ARTICLE_KNOWLEDGE }o--o{ TRAVEL_FACT : "selects"
    TRAVEL_FACT }o--o{ SOURCE_REFERENCE : "supported by"
    TRAVEL_FACT }o--o| TRAVEL_ROUTE : "occurred on"
```

## Article

Identity and lifecycle only — no title, no body.

- `kind` — `article` (travel articles, listed and syndicated), `page` (about, FAQ, legal), or `note` (short personal diary notes).
- `status` — `draft` | `scheduled` | `published` | `archived`.
- `currentRevisionId` — what the editor is working on.
- `publishedRevisionId` — what the public site renders.

- `experienceTags` — what the trip felt like, from a closed vocabulary
  (`exciting`, `moving`, `thrilling`, `funny`, `discovery`, `challenge`,
  `unforgettable`). Identifiers only; labels are the frontend's. Stored as a
  JSON array on the article (not the revision), exported to the Markdown
  frontmatter. See [Editorial model](EDITORIAL.md).

Saving in the admin never changes the live page: publishing swaps the pointer.

`note` reuses the same immutable revision and publication pointer. Notes have a
separate `/notes` index and `/notes/<slug>` pages; they do not enter travel
article archives, rankings, RSS, or travel knowledge. They can have a short
body, no summary, and no cover photo. `note_related_articles` stores optional
links to travel articles and is copied into `publication_metadata` at publish
time so editing links does not change the current public version.

Migration `0024_diary_notes.sql` adds the note-to-article relation and reserves
the built-in `/notes` route. It does not rewrite existing article rows.

## ArticleRevision

Immutable. Editing creates revision _n+1_; the published snapshot is untouched.
`bodyMarkdown` is the canonical body — never HTML, never MDX
([ADR 0001](adr/0001-markdown-canonical-content.md)).

## ArticleEmbed

Structured content Markdown cannot express (cost tables, maps, notices),
referenced from the body as `{{embed:anchor-key}}`. The payload says _what_ the
thing is; which component renders it is a frontend decision.

## Collection

A `series` or `journey`: an ordered group of articles with its own URL.

- `themeMusic` — optional music a reader can choose to play while reading a
  series: `provider` (`apple_music`), the share `url` in its canonical
  listening form, an optional `title` and `enabled`. Never player markup. Only
  enabled music reaches the content snapshot; a switched-off URL stays in D1.
  The player is built from the URL by the frontend (`parseThemeMusic`).
- `articleDefaults` — tag ids, category ids and experience tags the admin
  editor adds when an article joins the collection. Editor convenience only;
  saving a collection never touches member articles or revisions.
- `updatedAt` — last admin edit, compared with the site's last deploy request.

Migration `0022_collection_theme_music.sql` adds these as nullable / defaulted
columns; existing rows start with music off and no defaults.

## Ranking

"ともきち的ランキング" on the home page, edited in the admin (`/v1/admin/rankings`).

- `title`, `note` (handwritten aside), `experienceTag` (where "more" links, or null), `sortOrder`.
- `photoMediaId` — one photo chosen from the media library for the ranking card; null hides the photo.
- `picks` — ordered `{ articleId, comment }`, first is #1, at most 15. Stored as a
  JSON column. The content snapshot keeps only picks whose article is published;
  a ranking left with none is not rendered.
- Never deleted; emptying the picks hides one.

## SearchWord

Readings and other spellings the site search answers to, edited in the admin
with `save_search_words` (the admin has no screen for it). Never shown on the site.

- `word` — a spelling the articles use ("CHAGEE"); `also` — what readers type
  instead ("チャジー", "霸王茶姬"). Stored as a JSON column; a spelling appears once
  in the whole list.
- At build time, an article that mentions `word` or any of `also` in its title,
  summary, tags or body gets all of them in its search text. The body itself is
  not put in the search text.
- Kana type, width, case and small kana are folded by the search, so one of
  each is enough.

Migration `0032_search_words.sql` creates the (empty) table.

Migration `0023_rankings.sql` creates the table and seeds the rankings with no picks.
Migration `0028_ranking_photos.sql` adds the optional photo and carries over the
current #1 cover as the initial choice where one exists.

## Location / LocationName

One table for every geographic level (`continent` … `district`), nested through
`parentId`. Names live in `location_names`, one row per locale, so adding a
language never touches `locations`.

## Place

Shops, hotels, airports and attractions, attached to a location. Feeds
schema.org `Place` types and place-based related articles.

## Route

`path`, `targetType`, `targetId`, `isCanonical`, `redirectTo`, `noindex`.
Article URLs are frozen from the previous site; every other URL that moved kept
a 301 in this table.

## MediaAsset / ArticleMedia

The asset stores bytes and intrinsic size. Alt text and caption live on the
_usage_, because the same photo describes something different in each article.
Derived formats are rebuildable and are not stored: `pnpm media:build`
regenerates the AVIF/WebP ladder from the originals in `media/`.

## ContactMessage

Contact form submissions received before the form moved to the shared inquiry
platform. New submissions are not stored here. The sender's address was stored
as a salted hash and never in the clear.

## AIArtifact

Sidecar output attached to an entity and the revision it was derived from.
Never a source of truth ([ADR 0004](adr/0004-ai-artifacts-non-canonical.md)).

## Travel knowledge and provenance

`TravelFact` is a reusable claim, not a loose string in frontmatter. It carries a
kind, verification state, provenance, time, optional typed value, volatility and
stable references to articles, places, sources and a travel route.

Provenance has four meanings:

- `firsthand` — Tomokichi personally experienced it; `experiencedAt` is required;
- `official` — checked against an official source; source and `verifiedAt` required;
- `researched` — supported by a non-official external source;
- `derived` — recommendation or inference based on other information.

AI may create `candidate` facts. A `firsthand` fact can become `verified` only via
`verifyFirsthandCandidate`, which requires a human author identity. This invariant
is also checked against the full exported graph by `pnpm check:knowledge`.

`TravelRoute` is an experienced transport/walking route. It is intentionally
separate from the existing `Route`, which owns public URLs.

`ArticleKnowledge` selects facts and routes for one immutable article revision and
adds editorial structures such as Quick Answer and a decision table. Publishing a
new revision can therefore keep the old live knowledge projection stable until its
matching knowledge record is ready.

## Persistence and migration

Migration `0008_travel_knowledge.sql` adds portable relational identity and small
JSON value-object columns. The public build snapshot is versioned by
`ArticleKnowledge.schemaVersion`; incompatible changes require an append-only D1
migration and an explicit snapshot migration. Existing Markdown remains valid, so
articles can move incrementally rather than through a destructive rewrite.

The first migrated slice covers Mirador del Valle, CHAGEE menu explanations and
Aswan → Abu Simbel. Facts not evidenced by the existing articles or owner-provided
architecture notes were deliberately not invented.

## Affiliate providers

`affiliate_providers` is the one registry of affiliate partners and
`affiliate_provider_revisions` keeps every saved version. `affiliate_offers.provider_id`
points at it; an offer's `provider` stays the GA4 event name so history keeps its
key. The public snapshot carries names and link shapes only. Migration 0040 is
expand-only. See [affiliate-providers.md](features/affiliate-providers.md).
