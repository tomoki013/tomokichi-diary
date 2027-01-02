# Development

最終更新: 2026-09-21。コマンドはこのリポジトリで実際に動くものだけ。

## Requirements

| もの     | 版                           | 出所                                                                                                                            |
| -------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Node     | **26.15.1**                  | `mise.toml`（`latest` は使わない、`ARCHITECTURE.md`）                                                                           |
| pnpm     | **11.11.0**                  | `mise.toml` / `package.json` `packageManager`                                                                                   |
| mise     | 任意だが推奨                 | `mise install` で上の 2 つが揃う。CI も `jdx/mise-action`                                                                       |
| Chrome   | Lighthouse 用（`pnpm perf`） | ローカルの `Google Chrome.app`。headless で起動                                                                                 |
| cf       | 各アプリの devDependency     | deploy / D1 / secret / rollback。手元で使う人だけ `cf auth login`                                                               |
| wrangler | 各アプリの devDependency     | cf のビルド実装（`cf-wrangler`）と、R2 の Cache-Control 付きアップロード（`media:sync`）、D1 への大きな SQL の投入（`db:seed`） |

## Setup

```bash
git clone <repo> tomokichi-diary && cd tomokichi-diary
mise install          # node / pnpm
pnpm install          # --frozen-lockfile が CI の挙動
cp .env.example .env  # 必要なら。既定値で動く
pnpm run ci           # 全部通れば環境は正しい（約 3.5 分、Lighthouse 込み）
```

`pnpm ci`（ハイフン無し）は pnpm 組込みの clean install なので **必ず `pnpm run ci`**。

## Environment

`.env.example` が一覧。公開サイトはビルド時に読む（`PUBLIC_*`）、Admin は `VITE_API_URL`、API は Worker の vars / secrets。

| 変数                        | 既定                                                                               | 用途                                                                                                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_SITE_URL`           | `https://tomokichidiary.com`                                                       | canonical / sitemap / OG                                                                                                                                                    |
| `PUBLIC_INDEXABLE`          | `true`                                                                             | `false` で全ページ noindex + robots 全拒否（プレビュー用）                                                                                                                  |
| `PUBLIC_MEDIA_URL`          | `https://media.tomokichidiary.com`                                                 | R2 のメディアドメイン                                                                                                                                                       |
| `PUBLIC_BUILD_TIME`         | 未設定                                                                             | 固定すると同一コミットのビルドが byte 同一                                                                                                                                  |
| `PUBLIC_API_URL`            | `https://api.tomokichidiary.com`                                                   | お問い合わせフォームの POST 先                                                                                                                                              |
| `PUBLIC_TURNSTILE_SITE_KEY` | 未設定                                                                             | 未設定ならフォームを描画しない。dev では試験キー                                                                                                                            |
| `VITE_API_URL`              | `http://localhost:8787`                                                            | Admin → API。本番ビルドは `https://api.tomokichidiary.com`                                                                                                                  |
| API secrets                 | `cf workers secrets update <NAME> --worker tomokichi-diary-api --type secret_text` | `ADMIN_TOKEN`, `LOCAL_OPERATOR_TOKEN`, `TURNSTILE_SECRET_KEY`, `IP_HASH_SALT`, `LIKE_HASH_SALT`（`apps/api/src/env.ts`）。ローカルは `apps/api/.dev.vars`（gitignore 済み） |
| API vars                    | `apps/api/cloudflare.config.ts`                                                    | `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `OPERATOR_ACCESS_AUDS`, `ALLOWED_ORIGINS`, `TURNSTILE_EXPECTED_HOSTNAME`                                                                |
| Audit retention             | GitHub Actions `production` environment                                            | `AUDIT_RETENTION_DAYS` (optional, minimum and default 180)                                                                                                                  |

## Install / Development server

```bash
pnpm --filter @tomokichi/web dev        # http://localhost:4321（Claude Code の launch.json と同じ）
pnpm --filter @tomokichi/admin dev      # http://localhost:5173（VITE_API_URL の API を叩く）
pnpm --filter @tomokichi/api dev        # http://localhost:8787（cf dev、ローカル D1/R2）
pnpm --filter @tomokichi/mcp-server dev # 公開 MCP
```

Claude Code の `.claude/launch.json` には `api`（8795）と `admin`（5173、`VITE_API_URL=http://localhost:8795`）もある。ローカル D1 が空なら `apps/api` で `cf d1 migrations apply <DB ID> --local --persist-to .cloudflare/state --dir ../../migrations` → リポジトリ直下で `pnpm db:seed:local`。DB ID は `apps/api/cloudflare.config.ts` の `DB`。`cf dev` が読むのは `apps/api/.cloudflare/state`（以前の `.wrangler/state` ではない）。`--persist-to` が無いと別の場所（`~/.config/cloudflare/state`）に書かれる。Admin の「問い合わせ」は `INQUIRY_OPERATOR`（別 Worker への Service Binding）、「MCP 接続」は `MCP_CONNECTIONS` が要るので、ローカルではそれぞれの Worker を同時に立てない限りエラー表示になる。

公開サイトは `export/` から静的生成するので、ローカルでは **D1 が無くても動く**（ADR 0006）。記事の正本は本番 D1 で、本番のビルドは D1 の公開版を取得して作る。Git の `export/` はローカル開発とコード CI 用のスナップショットなので、ここを直しても本番には出ない。記事を直すときは管理画面か operator MCP（[OPERATOR_MCP.md](OPERATOR_MCP.md)）。ローカルの DB は `.data/tomokichi.db`（`pnpm db:restore-local` で `export/` から作り直せる）。

`export/` は古いことがある（記事が足りない、`**` がそのまま出るなど）。本番と同じ記事で見たいときは `pnpm export:published` で本番 D1 の公開版を `.data/published-export` に写し、`.claude/launch.json` の `web-published`（4322）か `CONTENT_EXPORT_DIR=../../.data/published-export pnpm --filter @tomokichi/web dev` で開く。`cf` のログインを使って SELECT だけを送り、公開の記録は変えない。写しは Git に入らず、`export/` も変わらない。`scripts/content-release.ts pull` は公開の記録に書き込むので、手元では使わない。

一言日記は記事と同じ revision・公開版・メディア管理を使い、Admin の「一言日記」または Operator MCP から編集する。通常記事の一覧や Knowledge には混ぜない。日記の公開・取り下げも既存のサイト公開パイプラインを通る。DB / export 形式を変える場合は [RELEASE.md](RELEASE.md) と [publication-pipeline.md](features/publication-pipeline.md) の順序を確認する。

## Build

```bash
pnpm build                                   # 全アプリ
PUBLIC_SITE_URL=https://tomokichidiary.com PUBLIC_INDEXABLE=true pnpm --filter @tomokichi/web build
pnpm media:build                             # media/** → .cache/images（AVIF/WebP ラダー、CI でキャッシュ）
```

本番用のビルドは **必ず** `PUBLIC_SITE_URL` と `PUBLIC_INDEXABLE=true` を付ける（既定のままだと noindex が入る。`OPERATIONS.md`）。

## Cloudflare CLI（cf と wrangler）

Worker の設定は各アプリの `cloudflare.config.ts`（cf の形式）。`wrangler.toml` は無い。Wrangler 固有の設定（静的アセットのディレクトリ、HTML の text import）だけ `wrangler.config.ts` に残る。

| 操作                | コマンド                                                                                                                                                                                                | 備考                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| deploy              | `pnpm deploy:*` → `cf-wrangler build && cf deploy --prebuilt`                                                                                                                                           | `cf-wrangler` は cf が Wrangler に委ねるときと同じビルド実装。`--prebuilt` で cf に Vite / Astro をフレームワークとして再検出させない |
| dev（api）          | `cf dev`                                                                                                                                                                                                | ローカル状態は `apps/api/.cloudflare/state`                                                                                           |
| D1 migration / seed | `pnpm db:migrate` / `pnpm db:seed`                                                                                                                                                                      | cf の D1 コマンドは DB 名ではなく ID を取る。`db:seed` は wrangler（cf は SQL ファイルを受け取れない）                                |
| secret              | `cf workers secrets update <NAME> --worker tomokichi-diary-api --type secret_text`                                                                                                                      | `--text` を付けなければ値は対話プロンプトで入れるので、シェル履歴に残らない。確認は `cf workers secrets list --worker …`              |
| R2 へのメディア送信 | `pnpm media:sync`（wrangler）                                                                                                                                                                           | `cf r2 objects put` は Cache-Control を付けられない                                                                                   |
| rollback            | `cf workers versions list --worker <Worker 名>` で前の version を見て、`cf workers deployments create --worker <Worker 名> --strategy percentage --versions '[{"version_id":"<id>","percentage":100}]'` | 前の version に 100% を向ける（wrangler rollback と同じ）                                                                             |

cf は exact で固定する。`apps/chagee` だけは Astro の Cloudflare アダプター（15 以上）が `cloudflare.config.ts` を読んで `astro build` で `.cloudflare/output/v1/` に書き出すので、`cf-wrangler` を使わず `astro build && cf deploy --prebuilt` で配信する。ほかのアプリは上の `cf-wrangler build` で運用する。

## Debug

| 目的                | 手段                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| CI が落ちた理由     | `.artifacts/ci/summary.json`（stable code）。`OPERATIONS.md` がコード別の runbook                         |
| 1 ページの SEO      | `pnpm build` → `pnpm check:seo`。`SEO_*` コードで報告                                                     |
| 旧 URL が解決するか | `pnpm check:routes`（ローカル dist）、`pnpm verify:live <base>`（デプロイ先）                             |
| リンク切れ          | `pnpm check:links`                                                                                        |
| Lighthouse          | `pnpm perf`（desktop と mobile）。1ページだけなら `pnpm exec lighthouse <url>`                            |
| WebMCP              | ブラウザで記事を開き `document.modelContext`。`pnpm check:agents` が生成物を検査                          |
| MCP 本番            | `pnpm verify:mcp https://mcp.tomokichidiary.com`                                                          |
| 型                  | `pnpm typecheck` + `pnpm --filter @tomokichi/web exec astro check`（後者は CI 外。2026-09-21 に 0 error） |

## Common commands

`ARCHITECTURE.md` の Commands 表が正本。よく使う順:

```bash
pnpm run ci            # format / lint / typecheck / boundaries / knowledge / test / media / build / routes / agents / seo / links / perf
pnpm test              # vitest
pnpm format            # prettier --write
pnpm lint              # oxlint + eslint(astro)
pnpm export:data       # ローカル DB → export/（本番には出ない）
pnpm knowledge:catalog # export → WebMCP/MCP の read model
pnpm knowledge:backlog # 人手レビュー待ちの記事一覧
```

## Troubleshooting

| 症状                                            | 対処                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `pnpm ci` が clean install を始めた             | `pnpm run ci`                                                                               |
| `FORMAT_CHECK_FAILED`                           | `pnpm format`                                                                               |
| `BOUNDARY_VIOLATION`                            | `packages/` から framework を import している。port に出す（`scripts/check-boundaries.ts`） |
| `ROUTE_LEGACY_MISSING`                          | 旧 URL を消した。redirect route を足す（削除しない）                                        |
| `SEO_IMAGE_URL_INVALID`                         | `mediaUrl()` の結果を `absoluteUrl()` に通した（`OPERATIONS.md`）                           |
| `PERF_*`                                        | Chrome が無い / hero の `width`/`height` 欠落                                               |
| `astro check` が `dataLayer` や `path` で落ちる | 2026-09-21 に修正済み。再発したら `apps/web/src/lib/analytics.ts` の `declare global`       |
| Admin にログインできない                        | `VITE_API_URL` が空文字（`data/client.ts` のコメント）/ `ADMIN_TOKEN` 未設定 = API 閉鎖     |
| 画像が 404                                      | `media/` にある → `media:build` → `media:sync`（`OPERATIONS.md` Media）                     |

## 関連

- 構成: [ARCHITECTURE.md](ARCHITECTURE.md)、[DATA_MODEL.md](DATA_MODEL.md)
- テスト: [TESTING.md](TESTING.md)
- リリース・切替: [RELEASE.md](RELEASE.md)、[OPERATIONS.md](OPERATIONS.md)
- 分析・やること: [analytics.md](analytics.md)、[analysis/](analysis/)、[TODO.md](TODO.md)
