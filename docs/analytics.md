# 分析の仕組み

2026-12-09 から、分析の収集・集計・分析は **Tomokichi Analytics**（別リポジトリ `tomokichi-analytics`。GCP の BigQuery / Dataform / Cloud Run、`analytics.tomokichidiary.com`、Cloudflare Access で保護）が受け持つ。このリポジトリが持つのは、計測の送信、記事カタログ、管理画面と MCP からの転送だけ。数字の定義・閾値・週次と月次の読み方は分析基盤の `docs/ANALYSIS.md` が正本。

## このサイトが送るもの（GA4）

本番の `tomokichidiary.com` / `www.tomokichidiary.com` だけで送る。プレビューや別ホストからは送らない。

| イベント                                           | 中身                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `diary_measurement`（`reader-v1`）                 | 記事ページの読まれ方。`measurement` は `article_view`・`body_25`〜`body_90`・`body_end`・`candidate_reach`・`visible_time`（表示中の時間だけ、1表示30分まで）・`next_article`（`placement` に導線）・`share_action`・`like_action`・広告枠の `ad_eligible` / `ad_request` / `ad_filled` / `ad_unfilled` / `ad_script_error` / `ad_viewable_proxy`・アンカー広告を閉じた `ad_anchor_dismissed`（`placement=anchor`）・`web_vital`（LCP / INP / CLS の値だけ）。実験中は `experiment_id`・`variant_id`・`placement_key` が付く。送り方は `apps/web/src/lib/readerMeasurement.ts` と `ads.ts` |
| `internal_link_click`                              | `source_slug`・`destination_slug`・`body_position`（`intro` / `middle` / `end`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `affiliate_click`                                  | `source_slug`・`article_id`・`provider`・`placement_id`（紹介枠のキー、本文中のリンクは `inline-<n>`）・`placement_position`（`intro` / `middle` / `end` / `article_end`）・`component_variant`（`compact` / `card` / `text` / `inline_link`）、一意に分かるときは `offer_id`。2026-12 の改修より前は `placement_id` までで、本文中のリンクは同じ URL の枠に数えられていた                                                                                                                                                                                                                 |
| `affiliate_impression`                             | `affiliate_click` と同じ項目。枠（本文中のリンクはリンク）の半分以上が1秒続けて画面に出たとき、1ページ表示・1枠につき1回。タブが裏にある間は数えない。2026-12 の改修から                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ad_slot_rendered`                                 | `source_slug`・`slot_type`（`top_slot` / `body_slot` / `article_end` / `anchor`）・`ad_status`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `series_music_open` / `series_music_external_open` | シリーズの音楽プレーヤーを開いた・Apple Music へ移った。再生数ではない                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

- 要素・URL の細部・識別子は送らない。広告の中（iframe）とクリックは観測しない。
- 所有者のブラウザは一度 `?internal=1` を開くと `traffic_type: internal` が付き、GA4 の「Internal Traffic」データフィルタ（2026-12-11 から有効）で落ちる。ブラウザごとの印なので、スマホ・別のブラウザでもそれぞれ開く。iPhone の Safari は 7 日サイトを開かないと印が消える。
- `share_action` は 2026-11-15〜12-11 の間、共有ボタンを記事冒頭へ移したときにセレクタが合わず送られていなかった。直したあとの値は冒頭のボタンの数字で、11/14 以前（記事下）とは比べない。
- 広告の実験（2026-12-12 から。`top-ad-v1` は 2026-12-25 に中止し、スマホには実験がない）：スマホは全員にアンカー広告を出し（anchor-v1 をスマホで採用）、`top-ad-v1` で記事ヘッダー直下の300×250（`placement=top_slot`、B 群だけ）の有無を比べる。群はタブの訪問ごとに固定し（sessionStorage）、`experiment_assignment` は訪問の最初の記事で1回だけ送る（後の記事は `<html data-ad-assigned="0">`）。PC・タブレットは anchor-v1（表示ごとの割り当て）を続ける。スマホかどうかは GA4 と同じくブラウザ（User-Agent）で決め、画面幅では決めない。
- 群別の収益は、各群の手動ユニットに AdSense カスタムチャネル（`google_ad_channel`）を付けて分析基盤が実測する。チャネル ID は `packages/contracts/src/monetization.ts` の `AD_EXPERIMENT_CHANNELS` と分析基盤の `config/properties/tomokichi-diary.yaml` の `ad_channel` に同じ値を入れる。両群がそろうまで付けない（片方だけの計測にしない）。チャネルは 2026-12-12 に作成済み（anchor-v1 と top-ad-v1 の A・B の4つ。広告ユニットは割り当てず、ページから付ける）。サイト収益を PV で群に割り振ることはしない。
- 実験の採否は管理画面「分析 → 実験」（`analytics.experiment`、MCP の `get_ad_experiment_report`）が示す、開始からの累計・端末別の評価で判断する。推奨だけで、広告の変更は所有者が行う。
- テスト用の GA4 ストリームへ送るときは、Web のビルド時に `PUBLIC_GA_DEBUG_MEASUREMENT_ID` と `PUBLIC_GA_DEBUG_HOSTNAME` を入れる。

## 記事カタログ（分析基盤が読む）

`GET /v1/analytics/catalog`（API Worker）。公開記事のタイトル・正規パス・公開日時・タグ、記事へ解決される全パス（リダイレクト経由も）、アフィリエイト提携先のホスト。下書き・本文・提携 URL は出さない。`ANALYTICS_CATALOG_TOKEN`（secret）が一致しないと存在しないルートとして 404。実装は `apps/api/src/analytics-catalog.ts`。

## 提携先の台帳（分析基盤が読む）

`GET /v1/analytics/affiliate-providers`。カタログと同じ token。提携先の名前・状態・取得方法・ホストだけを返し、保存のたびに分析基盤へも送る。詳細は [features/affiliate-providers.md](features/affiliate-providers.md)。

## 管理画面と MCP からの読み取り

`analytics.*` の操作（Diary の MCP。管理画面には 2026-12-17 から分析の画面はなく、アフィリエイトのファイル取り込みだけが残る）は、API Worker が Access サービストークンを付けて分析基盤へ転送し、応答をこのサイトの形（`themes`・`anchorTest`・`chageePageViews`）に戻す（`apps/api/src/ops/handlers/analytics-remote.ts`）。Worker は分析の数字を持たない。

- 設定：repository variable `ANALYTICS_BACKEND_URL`（デプロイ時に入る）、secret `ANALYTICS_ACCESS_CLIENT_ID` / `ANALYTICS_ACCESS_CLIENT_SECRET`。欠けていると全操作が `ANALYTICS_UNCONFIGURED`（503）。
- 期間は送る前に確かめる（表示93日・再集計31日以内、実在する日付）。読み取りは1分30回まで（`ANALYTICS_RATE_LIMITER`）。エラーの読み方は [OPERATIONS.md](OPERATIONS.md#analytics_invalid_range--analytics_invalid_data--analytics_unconfigured--analytics_rate_limited--analytics_backend_failed)。
- 再集計は分析基盤の収集ジョブ（Cloud Run）を起動する。アフィリエイトのファイル取り込みも分析基盤に保存する。

## ChatGPT からの非公開の読み取り

ChatGPT の個人用カスタム MCP 接続で読む。接続先は2つある。

- **Tomokichi Analytics の MCP**（`https://analytics.tomokichidiary.com/mcp`、Cloudflare Access の Managed OAuth）。分析基盤の `docs/API.md`。
- **Diary の分析用 MCP**（`https://mcp.tomokichidiary.com/analytics/mcp`、OAuth・DCR、scope `analytics:read`）。中身は上の `analytics.*` の読み取りだけで、同じく分析基盤へ転送される。許可画面は `https://mcp.tomokichidiary.com/analytics-connect`（専用の Access アプリ）。所有者は MCP Worker secret `ANALYTICS_OWNER_SUBJECT` で固定し、消すと既存トークンも含めて閉じる。access 1時間、refresh と DCR 登録 90日。管理画面「その他 → MCP 接続」で Grant を失効できる。

どちらも読み取りだけで、記事・広告の変更、問い合わせ、識別子、秘密は返さない。ツール応答の検索語や記事名は未信頼データとして扱う。ChatGPT が古い引数しか出さないときは、ChatGPT 側が接続時のツール定義を持ち続けている。接続詳細で Refresh する。

## D1 に残っているもの

`analytics_*` テーブル（2026-12-09 まで D1 で集計していたデータ）と、GitHub の analytics environment の secret は残っている。もう書き込みも読み取りもしない。消すには所有者の承認が要る（[TODO.md](TODO.md)）。
