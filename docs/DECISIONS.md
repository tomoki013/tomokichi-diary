# Decisions

最終更新: 2026-09-21

ADR の索引と、ADR になっていないが実装から読み取れる判断。ADR 本文は `docs/adr/`。ここでは 1 行の要約と「その後どうなったか」を足す。根拠が無いものは `Reason unknown` / `Current implementation suggests …`。

## ADR 一覧（`docs/adr/`）

| #    | 決定                                                                 | 状態 / その後                                                                                             |
| ---- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 0001 | 本文は Markdown を正本にする（HTML/MDX を保存しない）                | 維持。`ArticleBody.astro` がビルド時に HTML 化                                                            |
| 0002 | URL は `routes` テーブルの data。slug から導出しない                 | 維持。`[...route].astro` がテーブルを走査、`check:routes` が旧 URL 194 件を守る                           |
| 0003 | core（domain/application/contracts/data/seo）は framework を知らない | 維持。`check-boundaries.ts` が CI で強制                                                                  |
| 0004 | AI 生成物は `ai_artifacts`、人が採用するまで表示しない               | 維持。`AIProvider` port、未設定でもビルド可                                                               |
| 0005 | CI は成功時 1 行、失敗時は stable code                               | 維持。`scripts/lib/report.ts`、`OPERATIONS.md` はコード別 runbook                                         |
| 0006 | 公開サイトは commit 済み `export/` から生成。D1 を読まない           | 維持。公開が 2 段階（Admin → export → deploy）になる帰結を監査 §13 A-1/A-2 で緩和予定                     |
| 0007 | 埋め込みは「何であるか」を保存し、コンポーネント名を保存しない       | 維持。`EmbedBlock.astro` / `CostReport.astro`                                                             |
| 0008 | series / journey は `Collection` entity                              | 維持。`/series/*` `/journey/*` は 301                                                                     |
| 0009 | 旅行知識は記事とは別の sidecar graph                                 | 維持。3 記事のみ移行、111 記事が backlog                                                                  |
| 0010 | CHAGEE ガイドは同じリポジトリの別サイト（別 Worker）                 | 新規（2026-10-13）。`apps/chagee`。ADR 0006 の対象外（リクエストごとに描画）。D1・R2 は 2026-12-28 に廃止 |
| 0011 | 管理画面・API・内部 MCP は1つの操作カタログを共有する                | 新規（2026-11-10）。`packages/contracts/src/operations`。ADR 0009 の確認を全事実に拡大                    |

## ADR 化されていない判断（コード・設定・履歴から）

| 判断                                                                                                | 根拠                                                                          | 状態                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **記事 URL（`/posts/*`）は凍結、それ以外（destination / journey / series / legal）は 301 で移動**   | `migration/legacy-routes.json` + `export/routes.json`（redirect 59 件）       | 決定済み。ただし移動した 37 URL の検索流入は未確認（監査 §4.2）。GSC を見て `isCanonical` を戻す余地あり                                                                                                                  |
| **写真の位置情報は保存前にサーバーで消す**                                                          | 元画像は公開 URL で誰でも開ける。2026-12-25 に既存 70 枚から除去              | 新規（2026-12-25）。`image-location.ts`。Exif の GPS と XMP の `GPS*` だけを同じ長さで空にし、画素・向き・ほかの情報は変えない（中を読めない圧縮済みの PNG 付加情報だけは丸ごと外す）。ハッシュは消した後のファイルで取る |
| **4 Workers、Pages を使わない**                                                                     | `ARCHITECTURE.md` Deployment。静的アセット Worker は per-request コストが無い | 維持                                                                                                                                                                                                                      |
| **CD は `main` への push で `Deploy` job。token は GitHub `production` environment の secret のみ** | `ci.yml`、`OPERATIONS.md` Releasing                                           | 2026-09-24 に復活。以前は secret 未設定で失敗し続けたため手動運用にしていた。PR からは token を読めない。D1 への seed は手動実行の時だけ                                                                                  |
| **Admin と API を同一ホスト（`/api`）に置き、Access 1 つで守る**                                    | `ARCHITECTURE.md` API、`apps/admin/worker/index.ts`                           | 維持                                                                                                                                                                                                                      |
| **お問い合わせはメールを送らず共通お問い合わせ基盤へ渡す（旧: D1 に保存）**                         | `OPERATIONS.md` Contact form                                                  | 維持。送信者 IP は salted hash                                                                                                                                                                                            |
| **画像は R2 の独自ドメイン、AVIF/WebP ラダーは再生成可能な成果物**                                  | `ARCHITECTURE.md` Media、`.cache/images`                                      | 維持                                                                                                                                                                                                                      |
| **末尾スラッシュ無し、`file` 出力**                                                                 | `astro.config.mjs` コメント（旧サイトと同じ挙動）                             | 維持                                                                                                                                                                                                                      |
| **Web フォント無し（システムフォント）**                                                            | `BaseLayout.astro`（フォント読み込み無し）                                    | **Reason unknown**。Current implementation suggests 性能優先（旧サイトは 41〜45 ファイル）。ブランドフォントを入れるなら 1〜2 weight                                                                                      |
| **WebMCP の catalog を各記事 HTML に inline**                                                       | `WebMcpTools.astro`                                                           | Current implementation suggests catalog が 3 記事で小さかったため。記事数に比例して膨らむ（監査 §9）                                                                                                                      |
| **`dateModified` を import 日で埋めた**                                                             | `export/articles.json`（全件 2026-08-24）                                     | Reason unknown（import の副作用と推定）。監査 SEO-3                                                                                                                                                                       |
| **JSON-LD の `about` に Location の slug**                                                          | `structured-data.ts:62`                                                       | `Location` に name が無く `location_names` を引かなかった。監査 SEO-2                                                                                                                                                     |
| **GA4 / GTM を入れていない**                                                                        | `BaseLayout.astro`                                                            | Reason unknown。`analytics.ts` は `dataLayer.push` 前提の形なので GTM を想定していたと読める。切替前に決める                                                                                                              |
| **タイトル区切りを `｜`（全角）に変更**                                                             | `site.ts` `titleSeparator`                                                    | Reason unknown。旧サイトは `\|`。順位影響は小                                                                                                                                                                             |
| **タグの slug がハッシュ（`tag-xxxxxxxx`）**                                                        | `export/tags.json`、`slugify` が非ラテンで諦める（`primitives.test`）         | 日本語タグ名から slug を作れないため。タグページを作る時に人が付ける                                                                                                                                                      |
| **お問い合わせの保持期限を決めていない**                                                            | schema に期限列無し                                                           | 未決定                                                                                                                                                                                                                    |
| **likes にレート制限を付けない**                                                                    | `routes/likes.ts`                                                             | Reason unknown。監査 §15 で追加を提案                                                                                                                                                                                     |
| **experienceTags は閉じた語彙で、`articles` の JSON 列**                                            | `entities/experience.ts`、migration 0009、`docs/EDITORIAL.md`                 | 気分から記事に入る導線の軸なので表記揺れを許さない。語彙は小さく常に記事と一緒に読むため join table にしない。既存 `tags` は自由語彙のまま                                                                                |
| **HOME の選定（ベストエピソード・ランキング）は記事 metadata に持たない**                           | `apps/web/src/lib/editorial.ts`                                               | 記事の内容を表す情報と、ページ上の編集的な見せ方を分ける                                                                                                                                                                  |
| **Lighthouse は desktop preset**                                                                    | `lighthouserc.json`                                                           | Reason unknown。mobile は 93〜95（監査 §11）                                                                                                                                                                              |

## 決めるべきこと（未決定）

2026-10-10: 本文写真は原本を無理に拡大せず、本文幅と高さ `min(40rem, 80svh)` に収める。遅延読み込み前も寸法を確保する。管理画面での写真追加と公開反映の現状は [MEDIA.md](MEDIA.md) に記載。

1. 切替時に `/destination/<city>` 等 37 URL を移動したままにするか（GSC の流入次第）。
2. GA4 を GTM 経由にするか gtag 直か。
3. `ADMIN_TOKEN` を Access 導入後に削除するか。
4. お問い合わせの保持期限。
5. AI クローラ（GPTBot 等）の robots 方針（今は全許可）。

2026-10-10: 管理画面は本番では同一originの `/api` を使う。D1を記事の正本として、公開操作から既存のGitHub ActionsでAstro/MCPを生成・反映する。ビルド用exportのGitコミットを公開手順から外す。本文・写真・関連付けをまとめて保存し、公開時点のmetadataを記録して下書きの混入を防ぐ。手順と初回設定は [ADMIN.md](ADMIN.md)。

2026-10-10: D1に残っていた `/collections/*` と `/trips/*` の旅行記canonical重複は、移行0012で同じ旅行記・言語の旧URLを301にする。旧URLを削除せず、正本切替後もURL検証を通す。D1 RESTの一括クエリは `{batch: [...]}` で送る。

2026-10-10 訂正: 最新の `tomoki013/tomokichi-diary` は2026-08-30から旅行記・連載の正本を `/collections/*` に統一している。0012の転送方向は誤りであり、追記移行0013で `/collections/*` を正本へ戻し、`/trips/*` と旧journeyはそこへ直接301転送する。公開済みの記事URLは維持する。予約公開はCloudflare無料枠のCron上限に達しているため、既存のPublish content Actionsの5分間隔実行に移す。

2026-10-10 公開状態監査: mainの強制ビルドも固有の公開要求として記録し、失敗を「反映済み」と誤表示しない。開始時に新しい編集要求が届いても、その要求を上書きせず公開待ちに維持する。記事一覧の件数は実際の絞り込み結果と一致させる。

2026-10-11 配信環境監査: root buildは先に `tsc --build` で共通パッケージの型定義を依存順に生成し、それからアプリをビルドする。従来はAPIによる型定義生成とMCPの型検査が並行し、空の配信環境でsrc/distのブランド型が混在して失敗し得た。ローカルCIの先行typecheckだけではこの初回ビルドの競合を検出できないため、生成物のない状態からもbuildを検証する。

2026-10-11: 記事一覧に選択式の一括公開を追加する。各記事の保存済み変更を既存の公開API・公開条件で検証し、成功分だけを公開版に切り替える。記事ごとの公開要求は反映待ちとしてDBに記録し、最後にGitHub Actionsを1回起動する。失敗した記事はタイトルと日本語の理由を表示し、旧公開版を維持する。予約・アーカイブ・変更のない公開版は選択対象から外す。新しいジョブ基盤やDBテーブルは追加しない。

2026-10-13: Analytics v2は既存BQ native exportを維持し、WIFによるbounded readと非公開D1のsource/day集計を採用する。公開JSONや公開R2へ分析値を保存せず、記事公開workflowから独立する。GSC site/URL粒度を分離。日次distinctを期間uniqueとして足さない。AdSense/ASP/AIは独立した任意adapter。旧集計撤去は本番移行ゲート通過後。2026-12-09 に Tomokichi Analytics（GCP）へ移し、D1 の集計は 2026-12-11 に撤去（[analytics.md](analytics.md)）。GA4未導入という上記記述は古く、現在は本番hostnameでgtagを遅延ロードしている。

2026-10-13: 利用者のUX優先の広告設定依頼を受け、DiaryのAdSense自動広告・自動最適化を停止。広告は記事末尾の固定300×250を1枠だけ、読了位置に近づいてから取得する。公開CMPの拒否・設定変更を維持し、初期描画、本文、写真、目次に広告を挿入しない。プレビューから広告を配信せず、収益による自動増設は行わない。[運用手順](OPERATIONS.md#analytics-and-ads)。

## 2026-10-17 — 収益化 Phase 2

収益化の下書きは専用D1テーブル、公開AdSense設定は既存publication_metadataに固定する。管理APIをAccess配下に置き、公開snapshot/exportの書込・読込でallowlistを再適用する。アフィリエイト案件と予定枠の管理情報は公開projectionを持たず、フラグを変更しても配信できない。広告は1枠、初期実験はCHAGEE記事1本に限定する。停止は既存の記事公開／静的再ビルドを通す。詳細: [monetization-phase2.md](features/monetization-phase2.md)。

## 2026-10-17 — 承認済みアフィリエイトの公開

所有者の正式リンク掲載指示に基づき、準備専用のPhase 2を拡張する。既定無効を維持し、サイト方針・記事モード・配置状態・確認済み案件の明示承認で公開を許可する。公開用allowlistと静的rendererは正式な提携リンクと表示内容だけを扱い、管理メモや未承認案件を排除する。案件変更・停止や公開方針の切替は影響記事を原子的に公開待ちへ進め、通常の再公開で反映する。外部ASPの審査・報酬の自動同期は行わない。詳細: [affiliate-release.md](features/affiliate-release.md)。

2026-10-27: トップのヒーロー写真はベストエピソードのカバーから独立して選び、既存メディアを記事への導線とセットで表示する。気分別の先頭5本は新しい順より編集選定を優先し、非公開や体験タグ変更時は該当する公開記事で補う。詳細: [EDITORIAL.md](EDITORIAL.md)。

2026-10-27 追記: 所有者の希望により、気分別の背景写真は編集選定前の表示に戻す。紹介記事の編集順は維持し、背景用の候補だけ元の選定ルールで組み立てる。

2026-10-28: シリーズのテーマ音楽はCollectionに共有URLと表示名だけを持ち、iframeやHTMLは保存しない。プロバイダは `apple_music` のみで、URL解析とプレーヤーは `packages/contracts/src/theme-music.ts` に追加すれば増やせる形にした。公開snapshotには有効な設定だけを出し、公開ページは読者の操作後にだけ公式プレーヤーを読み込む（自動再生・独自の再生状態の表示はしない）。シリーズの変更は記事のRevisionを作らず、既存のサイト全体の再生成で反映する。記事に付ける既定のタグ類もシリーズに持たせ、管理画面の関連付けで連動させる。詳細: [ADMIN.md](ADMIN.md#テーマ音楽シリーズ)。

2026-11-24: 記事の広告は末尾と、本文中に適切な段落があればその1枠を標準とする。個別の本文位置テストを終了し、広告ありの公開記事を対象に画面下部のアンカーの有無を比較する。記事本文を再公開せず共通設定を反映する。[運用手順](ADMIN.md#収益化)

2026-12-11（所有者判断）: アンカー広告の実験 anchor-v1 はスマホで終了し採用する（スマホの読者全員にアンカーを出す）。PC・タブレットは実験を続ける。スマホでは新しい実験 top-ad-v1 として、記事ヘッダー直下に300×250を1つ置く B と置かない A を比べる。影響が大きいため、群は訪問ごとに固定し、枠の場所は最初の描画から確保して表示のずれを作らず、群別の収益は AdSense カスタムチャネルで実測する（PV 按分はしない）。読了・回遊・可視時間・LCP・CLS をガードレールに非劣性で判定する。判定は分析基盤の累計評価に基づく推奨を見て所有者が行う。[analytics.md](analytics.md)

2026-12-17（所有者判断）: 管理画面に置くのは記事・日記・写真・問い合わせの4つと、事実の確認・MCP 接続の失効・アフィリエイトの実レポートの取り込みだけにする。ホーム・分析・広告の実験・収益化・シリーズ・ランキング・検索の別名・よくある質問・サイト反映・操作ログの画面は消し、操作は API と operator MCP に残す。紹介案件の取り下げ（`archive_affiliate_offer`、元に戻せる）と取り込み状況の読み取り（`get_affiliate_import_status`）を MCP に出す。サイト反映の失敗は画面上部の表示から、やり直せる。[ADMIN.md](ADMIN.md#画面の構成)

2026-12-23（所有者の実装仕様）: アフィリエイト提携先の正本を D1 の台帳1つにする。リンクの判定・計測ホスト・ポリシーの一覧・分析基盤の取り込み先は台帳から作り、コード・YAML・本文に提携先名を足さない。分析基盤は最後に正常だった台帳を持ち、受け取れないときも前の設定で動き続ける。未実装・未検証の取り込み処理は「できない」と表示し、別の会社の処理では代用しない。Klook は登録のみで、実物のファイルで確かめるまで実績を取り込まない。管理画面の「アフィリエイトの取り込み」は提携先の登録を加えて「アフィリエイト」にした。[affiliate-providers.md](features/affiliate-providers.md)

2026-12-23（所有者の実装指示書）: Trip.com のレポートは原本のファイルを operator MCP で受け取る。検証と取り込みは分析基盤の手動取り込みと同じ処理を使い、専用の許可 `operator:ingest` を設けて他の書き込みを渡さない。原本は分析基盤の非公開バケットに90日（初期案）。確定は管理画面の本人だけで、自動の確定は実ファイルの照合と承認のあと。報酬（commission）は実ファイルを確かめたうえで、予約IDで予約と1件にまとめて集計に入れる（`Booked` は未確定、調整の行があるファイルは取り込まない。同日に所有者が承認）。[affiliate-report-ingestion.md](features/affiliate-report-ingestion.md)

2026-12-23（本人判断）: Trip.com のレポートは、検証をすべて通れば本人の確定なしで取り込む。AI に確定の権限を渡すのではなく、分析基盤が条件（送信元の SHA-256 一致、確認する理由なし）を判定する。形式が未確認の提携先は対象外。

2026-12-25（所有者判断）: スマホの記事ヘッダー直下の広告（top-ad-v1 の B）をやめ、実験を終える。中止の線は、開始前から決めてあった許容幅（本文25%到達・末尾到達とも −2 ポイント）とし、累計でどちらかがこれを超え、かつ統計的にも悪化なら止める。12/11〜12/23（A 1,965表示・B 1,989表示）の本文25%到達は 77.6% → 74.3%（−3.3、95%区間 −6.2〜−0.4）、末尾到達は 33.4% → 31.0%（−2.4、区間は0をまたぐ）。1,000表示あたりの収益は 25円 → 48円と増えたが、額が小さく、読者が本文に入らなくなる害を取らない。スマホの下部アンカーと本文中・末尾の広告はそのまま。もう一度試すときは `buildAdPlan` の `mobileExperiment` と `top` を戻す。[analytics.md](analytics.md)

2026-12-28（所有者判断）: 管理用 MCP のログインを自作の OAuth から Cloudflare Access（Managed OAuth、パスキー）に替える。閲覧・レポート受付・管理の3段階は、許可画面のボタンではなく接続先の URL（それぞれ別の Access アプリ）で分ける。クライアントごとの接続の一覧・名前付け・失効は無くなり、失効は Access で接続先ごとに行う。OAuth の KV と、MCP Worker から D1 への権限は要らなくなった。
