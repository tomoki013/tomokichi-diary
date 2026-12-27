# 管理用 MCP（operator）

ChatGPT や Claude などの AI クライアントから、管理画面でできることを操作するための MCP です。スマホの ChatGPT からも使えるリモート接続と、手元で起動するローカル stdio 接続があります。どちらも同じツールです。

- **管理画面と同じ操作を使います。** ツールは操作カタログ（`packages/contracts/src/operations`）から自動で並び、`POST /v1/admin/ops/<名前>` を呼びます。入力検証・公開条件・操作ログは管理画面と同じ所で行います（ADR 0011）。
- **出さないもの**：削除、問い合わせへの返信・状態の変更・メモ・署名、問い合わせを MCP に見せる許可の切り替え、旅の事実の確認。これ以外を管理画面専用にするとテストが落ちます。
- **問い合わせ**：返信テンプレートの一覧・作成・更新（`list_inquiry_templates` / `create_inquiry_template` / `update_inquiry_template`）はいつでも。問い合わせの一覧・1件（`list_inquiries` / `get_inquiry`。相手のアドレスとやり取りをすべて含む）は、本人が管理画面の［問い合わせ → 設定 → MCP からの閲覧］で許可しているときだけ読めます（許可は D1 の `admin_settings`、毎回の呼び出しで確認。切れば次の呼び出しから 403）。全件を許可せずに一部だけ見せるときは、問い合わせの詳細の「AI への共有」で文章を確認して共有コードを作り、共通の MCP（`https://inquiry-mcp.tmkch.io/mcp`）をつないだ AI に `read_approved_inquiry` で読ませます（10分間・1回限り。この MCP では読めません）。許可中は、ホーム（`get_home`）にも未対応の件数が出ます。
- **権限は3種類**：リモートでは接続先の URL で決まります（下の表）。閲覧の接続には読み取りツールだけ、レポート受付の接続にはそれに加えてアフィリエイトのレポートを送る3つだけ、管理の接続には書き込みツールがすべて出ます。API も同じ判定で拒否します。
- **取り消しにくい操作には確認の入力が要ります**：`publish_article` は `confirmArticleId` に同じ ID、`publish_diary_note` と `publish_site` は `confirm: "publish"`、取り下げは `confirm: "unpublish"`、アーカイブは `confirm: "archive"`。

## ツール

既存のツール名は変えていません。主なもの（全部は接続したクライアントのツール一覧で見られます）:

| 領域     | 読み取り                                                                                                                                                                                                         | 書き込み                                                                                                                                                                                                                                                                                                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 記事     | `list_articles` `get_article` `check_publishable` `audit_article_bodies`                                                                                                                                         | `create_article_draft` `save_article_draft` `publish_article` `unpublish_article` `archive_article` `schedule_article` `set_article_series_and_tags` `set_article_experience_tags` `set_article_media`                                                                                                                                     |
| 日記     | `list_diary_notes` `get_diary_note` `check_diary_note_publishable`                                                                                                                                               | `create_diary_note_draft` `save_diary_note_draft` `publish_diary_note` `unpublish_diary_note` `set_diary_note_date` `set_diary_note_related_articles`                                                                                                                                                                                      |
| まとめ   | `list_series` `get_series` `list_taxonomy` `list_locations` `list_places` `list_rankings` `get_ranking` `list_search_words`                                                                                      | `create_series` `update_series` `create_tag` `create_ranking` `update_ranking` `save_search_words`                                                                                                                                                                                                                                         |
| 写真     | `search_media` `get_media_hash_status` `find_media_by_hash`                                                                                                                                                      | `upload_media`（Base64、20MB まで） `update_media`                                                                                                                                                                                                                                                                                         |
| 収益化   | `get_monetization` `get_article_ads` `check_article_ads` `get_affiliate_import_status` `get_affiliate_ingestion_status` `get_affiliate_collection_status` `list_affiliate_providers` `check_affiliate_providers` | `set_ad_layout` `move_body_ad` `save_article_ads` `save_monetization_settings` `create_affiliate_offer` `update_affiliate_offer` `archive_affiliate_offer`（取り下げ。元に戻せる） `save_affiliate_provider` `sync_affiliate_providers` `create_affiliate_report_upload` `upload_affiliate_report_file` `finalize_affiliate_report_upload` |
| 旅の知識 | `get_article_knowledge` `list_articles_without_knowledge` `list_pending_facts`                                                                                                                                   | `propose_travel_facts` `save_article_knowledge`（どちらも候補として入る）                                                                                                                                                                                                                                                                  |
| 運営     | `get_home` `publication_status` `get_like_activity` `list_activity`                                                                                                                                              | `publish_site` `recollect_analytics`                                                                                                                                                                                                                                                                                                       |

下書きの保存、分類や広告の変更は公開サイトを変えません。公開中の記事は `publish_article`（変更を公開）で、ランキングとシリーズは `publish_site` で反映されます。記事はランキングでは ID でも slug でも指定できます。

旅の知識は、AI が本文を読んで `propose_travel_facts` で事実の候補を登録し、本人が管理画面で確認する流れです。確認は MCP からはできません。

旅行記事の旅程は `create_article_draft` または `save_article_draft` の `journeyIds` に設定します。`list_taxonomy` で `kind: "journey"` の ID を確認できます。省略時は現在の設定を引き継ぎ、`[]` は全解除です。保存後に記事を公開すると旅程ページに反映されます。既存記事は初めて設定するまで従来の所属と表示順を引き継ぎます。

## 環境変数

| 変数                             | 内容                                                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `TOMOKICHI_LOCAL_OPERATOR_TOKEN` | 必須。本番 API の専用 secret `LOCAL_OPERATOR_TOKEN` と同じ値。操作の入口だけに通る。**リポジトリ内のファイルに書かない** |
| `TOMOKICHI_ADMIN_TOKEN`          | 移行用。専用トークンが無いときだけ使われる。管理 API の全操作に通るので、専用トークンへ替えたら外す                      |
| `TOMOKICHI_API_URL`              | 既定 `http://localhost:8787`（`pnpm --filter @tomokichi/api dev`）。本番は `https://api.tomokichidiary.com`              |
| `TOMOKICHI_OPERATOR_WRITE`       | `1` で書き込みツールを出す。未設定なら読み取りのみ                                                                       |

本番 API を相手にする場合、API Worker に `ADMIN_TOKEN` が設定されている必要があります（Cloudflare Access だけにしている場合はトークンが使えません）。

## クライアント設定例

Codex（`~/.codex/config.toml`）:

```toml
[mcp_servers.tomokichi-diary]
command = "mise"
args = ["-C", "/Users/tomokichi/dev/projects/tomokichi-diary", "exec", "--", "pnpm", "--silent", "operator:mcp"]
env = { TOMOKICHI_API_URL = "https://api.tomokichidiary.com", TOMOKICHI_LOCAL_OPERATOR_TOKEN = "（トークン）" }
```

Claude Code:

```bash
claude mcp add tomokichi-diary --env TOMOKICHI_API_URL=https://api.tomokichidiary.com --env TOMOKICHI_LOCAL_OPERATOR_TOKEN=（トークン） -- mise -C /Users/tomokichi/dev/projects/tomokichi-diary exec -- pnpm --silent operator:mcp
```

`mise -C` を外さないでください。クライアントは作業中のフォルダから起動するため、`pnpm --dir` だけでは、そのフォルダの Node に pnpm が無いと起動に失敗します。

書き込みを使うときだけ `TOMOKICHI_OPERATOR_WRITE=1` を追加します。このローカルサーバーを公開トンネルで外に出さないでください。ChatGPT（ブラウザ・スマホアプリ）からは次のリモート接続を使います。

## ChatGPT（スマホ含む）からのリモート接続

同じツールを MCP Worker でも提供します。本人だけが接続できます。できることは接続先の URL で決まります。

| 接続先                                            | できること                                                            |
| ------------------------------------------------- | --------------------------------------------------------------------- |
| `https://operator-read.tomokichidiary.com/mcp`    | 閲覧だけ                                                              |
| `https://operator-reports.tomokichidiary.com/mcp` | 閲覧と、[レポートの受付](features/affiliate-report-ingestion.md)の3つ |
| `https://operator.tomokichidiary.com/mcp`         | 閲覧と、すべての書き込み                                              |

- ログインは Cloudflare Access（Managed OAuth）が行います。ログイン方法はパスキーです。この Worker は OAuth のクライアント・トークン・許可を持ちません。
- 接続先ごとに Access アプリを分けています。ある接続先のために発行されたトークンは、ほかの接続先では使えません。
- Worker は届いたリクエストの Access の署名を API の入口 `OperatorIdentity` で毎回検証し、本人（Worker の secret `OPERATOR_OWNER_SUBJECT`）と、その接続先の Audience（`apps/api/cloudflare.config.ts` の `OPERATOR_ACCESS_AUDS`）の両方が合うときだけ通します。
- ツールは API の名前付き入口 `AdminOperator` を Service Binding（`OPERATOR_API`）で呼びます。**共有の `ADMIN_TOKEN` も D1 も MCP Worker に渡しません。**
- アクセストークンは15分で自動更新、接続は30日です。期限が切れたらクライアントからつなぎ直します。
- つなげるクライアントの戻り先は Access アプリの許可リストにあるものだけです（ChatGPT、Claude、Muse、手元のアプリ）。増やすときは3つの Access アプリの Allowed redirect URIs に足します。

### 接続手順

1. クライアントの MCP（コネクタ）の追加で、上の表の URL を入れます。ChatGPT Web は Plugins → 追加 → カスタムMCPサーバー、認証は OAuth です。
2. Cloudflare Access のログインが開くので、パスキーでログインして許可します。
3. スマホの ChatGPT アプリは、同じアカウントなら Web で作った接続をそのまま使えます。

普段は閲覧の接続を使い、書き込みが要るクライアントだけ管理の接続先につなぎます。変えるときは、いまの接続を消してもう一方の URL でつなぎ直します。

### 操作履歴

`list_activity` と記事編集画面の「履歴」に、使ったツールと操作が残ります。接続先の名前は、クライアントが送る User-Agent の先頭（自己申告）です。2026-12-28 より前の記録には、当時の接続名が残っています。

### 緊急停止

| 目的                 | 方法                                                                                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| すぐに全部止める     | `pnpm exec cf workers secrets delete OPERATOR_OWNER_SUBJECT --worker tomokichi-diary-mcp`。3つの接続先がすべて 403 になります。再開するときは設定し直します |
| 発行済みの接続を切る | Cloudflare の Zero Trust → Access controls → Applications で、その接続先のアプリの Revoke existing tokens を実行します。接続先ごとにまとめて切れます        |
| API 側の入口も閉じる | MCP Worker の `OPERATOR_API` バインドを外してデプロイすると 503 になります                                                                                  |

### 新しい接続先を足すとき

先に Access アプリ（本人だけ、パスキーだけ、Managed OAuth）を作り、その Audience を `OPERATOR_ACCESS_AUDS` に入れてから、`apps/mcp-server/src/hosts.ts` と `domains` に足します。順番を守らないと、Access の無いホストが公開されます（その場合も Worker は 403 で断ります）。

ローカルstdio Operatorを履歴上で識別するには、API Workerに `LOCAL_OPERATOR_TOKEN` を設定し、クライアント環境に `TOMOKICHI_LOCAL_OPERATOR_TOKEN` を渡します。これは操作の入口だけに通る専用bearer secretで、通常の `ADMIN_TOKEN` と異なる値にしてください。省略時も従来どおり `TOMOKICHI_ADMIN_TOKEN` で動作しますが、その場合は通常の管理APIトークンとして扱われ、Actorは `admin-token` になります。
