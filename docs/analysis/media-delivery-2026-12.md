# 画像配信基盤の棚卸し（2026-12-16）

本番の公開サイト・Cloudflare のログ・コードを突き合わせた結果と、それを受けた変更。運用手順は [MEDIA.md](../MEDIA.md#配信経路)。

## 1. 現状調査

### 1.1 実装（登録から配信まで）

| 段階     | 処理                                                                                                                     | 場所                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| 登録     | 管理画面・MCP からアップロード → R2 `originals/<sha先頭2>/<sha>.<拡張子>`、D1 `media_assets`                             | `apps/api`、`packages/application` media-use-cases |
| 本文保存 | 本文中のライブラリ写真を検出し、slug があれば `api…/v1/images/<slug>.<ext>` に揃え、`article_media` に「本文」として追加 | `linkBodyImages` / `withBodyUsages`                |
| 書き出し | D1 の公開版を読み、本文の slug URL を `/<保存キー>` に解決（別名表を含む）                                               | `loadContentSnapshot` → `canonicalImageLinks`      |
| 派生画像 | スナップショットの全写真について AVIF/WebP 340・704・1408px（原本以下）を生成。キャッシュ → R2 → 生成の順に再利用        | `scripts/media-build.ts`                           |
| HTML     | 本文の `/<保存キー>`・media URL を `<picture>` に、カード・拡大表示は WebP 派生画像、OGP・JSON-LD は原本                 | `apps/web/src/lib/images.ts`、`ArticleBody.astro`  |
| 同期     | 差分だけ R2 にアップロードし、全オブジェクトをオリジンで再確認                                                           | `scripts/media-sync.ts`                            |
| 配信     | `media.tomokichidiary.com`（R2 独自ドメイン + Cache Rule）                                                               | Cloudflare                                         |

ドキュメントとの差: `ARCHITECTURE.md` の Media 節が「画像は `media/` にある」前提のままで、管理画面のアップロードが R2 にしかないこと・公開時に取得していることが書かれていなかった（更新済み）。

### 1.2 本番 HTML の画像参照（sitemap 全 193 ページ + RSS、並列 3・150ms 間隔）

| 分類                                          | 参照数 |
| --------------------------------------------- | -----: |
| media ドメインの派生画像（WebP）              |  5,855 |
| media ドメインの派生画像（AVIF）              |  5,551 |
| media ドメインの原本                          |  2,805 |
| サイトのアイコン（favicon・apple-touch-icon） |    386 |
| **API 画像エンドポイント（`/v1/images/`）**   |  **0** |
| **サイトのホストの `/images/`**               |  **0** |
| 外部ホスト                                    |      0 |

原本 2,805 件の内訳: `<picture>` 内のフォールバック `<img>` 2,215（AVIF/WebP 対応ブラウザは取得しない）、OGP 322、JSON-LD 262、RSS 6。**`<picture>` の外で原本を表示している `<img>` は 0**。

ユニーク URL 2,630 件を GET/HEAD（並列 4・40ms 間隔）: すべて 200、リンク切れ・派生画像の欠損 0。Content-Type の不一致は 3 件（`.jpg` のキーに PNG のバイト列。`images/India/indian-scary-town1.jpg`・`images/Thai/khao-san-street-at-night.jpg`・`images/Vietnam/vietnam-bus.jpg`）。ブラウザは中身で判定するので表示に影響はなく、派生画像は正しい形式。

OGP/JSON-LD の原本: ユニーク 106 枚、中央値 170KB、最大 3.8MB、1MB 超 7 枚、5MB 超 0 枚。

### 1.3 実ブラウザ（Lighthouse、本番、改修前）

| 端末         | ページ                  |   LCP |   CLS |  総転送 | 画像転送 | 画像リクエスト | API 経由 | 原本 | AVIF |
| ------------ | ----------------------- | ----: | ----: | ------: | -------: | -------------: | -------: | ---: | ---: |
| モバイル     | `/`                     |  6.3s |     0 | 1,003KB |    653KB |             18 |        0 |    0 |   18 |
| モバイル     | `/posts/spain5`         |  3.0s | 0.008 | 1,326KB |    442KB |             14 |        0 |    0 |    6 |
| モバイル     | `/posts`                |  2.7s |     0 |   779KB |    438KB |             10 |        0 |    0 |    9 |
| モバイル     | `/destination/thailand` |  3.4s |     0 | 1,578KB |  1,299KB |             20 |        0 |    0 |   20 |
| デスクトップ | `/`                     | 0.61s |     0 | 1,128KB |    777KB |             23 |        0 |    0 |   23 |
| デスクトップ | `/posts/spain5`         | 0.57s |     0 | 1,111KB |    358KB |             10 |        0 |    0 |    7 |
| デスクトップ | `/posts`                | 0.58s |     0 |   610KB |    269KB |             16 |        0 |    0 |   15 |
| デスクトップ | `/destination/thailand` | 0.61s |     0 | 1,235KB |    956KB |             27 |        0 |    0 |   27 |

spain5 の画像リクエストのうち AVIF 以外は広告（AdSense・popIn）。モバイル `/` の LCP は画像の取得ではなく描画の遅れ（観測上、画像は 0.3 秒以内に取得完了）。LCP は 1 回ごとに 5.2〜6.3s と揺れる。

### 1.4 Cloudflare

| 項目                           | 結果                                                                                                                                                                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R2 独自ドメイン                | `media.tomokichidiary.com` → `tomokichi-diary-media`                                                                                                                                                       |
| Cache Rule                     | 「media images edge cache」（2026-10-17 設定）。GET で派生画像・原本とも `HIT`（age 最大約 49 万秒）。HEAD は `DYNAMIC` 表示                                                                               |
| Cache-Control                  | 派生画像 `public, max-age=31536000, immutable`、原本 `public, max-age=604800`（2,628/2,628 件が設計どおり）                                                                                                |
| API 画像エンドポイントの実行数 | Workers Logs、直近 7 日: **11 件**（API Worker 全体 7,972 件の 0.14%）。全件 200。参照元はローカルの管理画面プレビュー（`localhost:4331`）と未公開の下書き（Toledo・Barcelona の写真）。公開ページ由来は 0 |
| それに伴う D1 読み取り         | コード上 1 リクエストにつき `findBySlug` 1 回 → 約 11 回/週（Cloudflare の D1 指標での裏付けは未確認）                                                                                                     |
| R2 の読み取りリクエスト数      | **未確認**（R2 の操作数の指標は取得していない）                                                                                                                                                            |
| 画像配信の監視                 | Tomokichi Status の D03 が「代表画像: Owner 選定」のプレースホルダーで、無効のまま。オリジンを確かめる手段は無かった                                                                                       |

## 2. 問題点と影響範囲

指示書が想定していた「公開 HTML が API 経由で画像を取得している」状態は、本番には無かった。書き出し時の slug 解決と本文レンダラの `<picture>` 化が既に入っている。残っていた問題は、壊れたときに気付けないこと。

| #   | 問題                                                                                               | 影響                                                                                            | 対応                                                                            |
| --- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | `check:links` は `<img>`・`srcset` しか見ず、ホストも区別しない（パスだけで判定）                  | OGP・JSON-LD・CSS・RSS に API URL や外部画像が出ても公開が通る。API ホストの `/images/…` も通る | `check:media-delivery` を追加（CI 必須・公開前検査）                            |
| 2   | 原本を `<picture>` なしで表示しても検知できない                                                    | 数 MB の原本が本文に出る退行                                                                    | 同上（`MEDIA_UNOPTIMIZED`）                                                     |
| 3   | 写真配信の監視が未設定。キャッシュ済みの画像が 200 でもオリジンの状態は分からない                  | R2 側の障害を検知できない                                                                       | `_health/origin.png`（`no-store`）を同期で配置・検証。status に D03・D10 を定義 |
| 4   | 公開後の確認は公開マーカーだけで、写真が配信されているかは見ていない                               | Cache Rule・独自ドメインの設定ミスを公開ジョブが見逃す                                          | `content-release verify` でトップの写真を media ドメインから GET                |
| 5   | slug 解決・本文の `<picture>` 化・派生画像の計画・キャッシュ方針・API 画像ルートにテストが無かった | 書き換え時の退行                                                                                | テスト追加（下記）                                                              |
| 6   | `.jpg` のキーに PNG が 3 件                                                                        | 表示影響なし                                                                                    | 変更しない（キーを変えると公開 URL が変わる）。残存課題                         |
| 7   | モバイルのトップの LCP 5〜6 秒                                                                     | 画像配信ではなく描画側                                                                          | 対象外。残存課題                                                                |

## 3. 改修後のアーキテクチャ

配信の動作は変えていない。公開ページ → media ドメイン（R2 + エッジキャッシュ）の経路はそのままで、それを守る検査と確認を足した。

```
公開: D1 → export（slug→保存キー）→ media:build → astro build
      → content:check（… + check:media-delivery）→ media:sync（差分 + オリジン検証 + _health/origin.png）
      → deploy → verify（公開マーカー + media ドメインの写真）
閲覧: ブラウザ → media.tomokichidiary.com（エッジ → R2）     ※ Web Worker・API・D1 を通らない
互換: api…/v1/images/<slug>.<ext> → API Worker → D1 → R2   ※ 既存リンク・管理画面のみ
```

既存 API 画像 URL はリダイレクトにしない。理由は [MEDIA.md](../MEDIA.md#既存の-api-画像-url)。

## 4. 変更したコード・テスト

| 種類       | ファイル                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 検査       | `scripts/lib/media-delivery.ts`、`scripts/check-media-delivery.ts`、`scripts/media-delivery-allowlist.json`、`scripts/ci.ts`、`scripts/publication-checks.ts`、`package.json`、`packages/contracts/src/error-codes.ts`                                                                                                                                                                                                                                                                                                                                                                            |
| 同期       | `scripts/media-sync.ts`（`_health/origin.png`、`no-store`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 公開後確認 | `scripts/lib/publication-verify.ts`、`scripts/content-release.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| テスト     | `packages/application/.../__tests__/media-links.test.ts`（slug・別名・保存キー・往復）、`apps/web/src/__tests__/body-images.test.ts`（`<picture>`・srcset・sizes・拡大しない・カード/拡大表示）、`apps/web/src/__tests__/derivative-plan.test.ts`（ページが参照する派生画像 = ビルドが作る派生画像）、`scripts/lib/__tests__/media-delivery.test.ts`（分類・抽出・各検出・allowlist）、`scripts/lib/__tests__/media-sync.test.ts`（キャッシュ方針・差分・失敗時に停止）、`scripts/lib/__tests__/publication-media-verify.test.ts`、`apps/api/src/__tests__/media.test.ts`（既存 slug URL の互換） |

実ビルド（コミット済み export、200 ファイル）で `check:media-delivery` は合格（派生画像 11,812・原本 2,869・API 0・外部 0）。API の OGP と `<picture>` なしの原本を入れたページを足すと `MEDIA_VIA_API`・`MEDIA_UNOPTIMIZED` で失敗することを確認。`pnpm run ci`（Lighthouse 以外）合格、テスト 477 件。

指示書の「管理画面・MCP からの画像挿入・公開テスト」は既存の `apps/api/src/__tests__/media.test.ts`「photos in an article body」（slug URL・media URL での挿入と関連付け）と、書き出し側の新テストの組み合わせで担保した。管理画面の画面操作としての E2E は追加していない。

## 5. 改修前後のパフォーマンス

公開ページの HTML・画像 URL・Cache-Control はこの変更で変わらない（Web のソースは変更なし、テストのみ追加）。そのため閲覧時の指標（LCP・CLS・転送量・画像リクエスト数・キャッシュヒット）に差は生じない前提で、**改修後の本番計測はしていない**。改修前の値は 1.3 節。

公開処理への追加は `check:media-delivery`（ローカル実測 1 秒未満、他の検査と並列）、同期時の 68 バイトの PNG 1 件、公開後の写真 GET 最大 8 件。公開ジョブ全体の時間への影響は未計測。

D1 の読み取り・Workers 実行数の削減は、もともと公開ページからの API 画像取得が 0 件だったため、この変更による削減は無い。

## 6. Cloudflare 設定の変更

なし。Cache Rule・R2 独自ドメインは変更していない。マージ後の最初の公開で R2 に `_health/origin.png`（`no-store`）が追加される。エッジ TTL がオリジンの Cache-Control に従う設定なので BYPASS になる想定だが、作成後に `cf-cache-status` を確認する必要がある。

## 7. ステータスサイトの監視変更

tomokichi-status に別 PR。

- D03 を `https://media.tomokichidiary.com/_img/0681e8366cacb977-340.avif`（自己紹介写真の派生画像。全ページの構造化データが使い、キーは原本の SHA-256 から決まる）に確定し `verified`。
- D10 `https://media.tomokichidiary.com/_health/origin.png` を追加（オブジェクトが作られるまで `proposed`）。
- 公開項目「写真配信」の追加と UptimeRobot への登録は、Owner の承認後（公開範囲は Owner 決定事項で、テストが「公開項目は登録済みモニターだけ」を強制している）。

本番を止める障害試験はしていない。API・D1 から独立していることは、公開 HTML に API 参照が無いこと（検査）と、media ドメインが Worker を経由しない R2 独自ドメインであることによる。

## 8. 切り戻し

[MEDIA.md「切り戻し」](../MEDIA.md#切り戻し)。どれもコードの revert だけで戻り、データ・公開 URL・Cloudflare 設定に戻す作業は無い。

## 9. 残存課題・未確認

- R2 の読み取り操作数、D1 の読み取り量の Cloudflare 指標での確認（未取得）。
- `_health/origin.png` が実際に BYPASS になるか（作成後に確認）。
- `.jpg` キーの PNG 3 件。
- OGP の原本は最大 3.8MB。全 SNS の上限内だが、JPEG の 1200px 派生を作れば軽くできる（派生の種類が増えるので見送り）。
- モバイルのトップの LCP（画像以外が原因）。
- 一覧カードの一部で、表示枠に対して大きめの候補が選ばれる（Lighthouse の指摘。`object-fit: cover` の縦長枠では妥当な場合が多く、効果は未検証）。
- CHAGEE ガイド（`apps/chagee`）の画像配信には何も適用していない。
- Cloudflare 自体の障害では写真も届かない（依存は残る）。
