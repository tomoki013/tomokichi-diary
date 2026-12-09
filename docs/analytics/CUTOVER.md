# Tomokichi Analytics への切り替え

分析の収集・集計・分析は独立した Tomokichi Analytics（GCP: BigQuery / Dataform / Cloud Run、
`analytics.tomokichidiary.com`、Cloudflare Access 保護）へ移る。この Worker は次の2つだけを持つ。

- `GET /v1/analytics/catalog`：分析基盤が1日1回読む記事カタログ（公開記事のタイトル・正規パス・公開日時・タグ、
  記事へ解決される全パス、アフィリエイト提携先のホスト）。下書き・本文・提携URLは出さない。
  `ANALYTICS_CATALOG_TOKEN`（secret）が一致しないと存在しないルートとして404。
- 管理画面とDiary MCPの `analytics.*` 操作：`ANALYTICS_BACKEND_URL` とAccessサービストークン
  （`ANALYTICS_ACCESS_CLIENT_ID` / `ANALYTICS_ACCESS_CLIENT_SECRET`）が揃うと分析基盤へ転送し、
  応答を従来の形（themes / anchorTest / chageePageViews）へ戻す。揃わない間は従来のD1実装。

## 切り替え手順（所有者の承認後）

1. API Worker secret `ANALYTICS_CATALOG_TOKEN` に、GCP Secret Manager `ta-content-catalog-token` と同じ値を設定する。
   分析基盤の収集ジョブで `collect:content` が成功することを確認する。
2. API Worker secret `ANALYTICS_ACCESS_CLIENT_ID` / `ANALYTICS_ACCESS_CLIENT_SECRET` に Diary 用サービストークン
   （Access アプリ「Tomokichi Analytics」の non_identity ポリシー）を設定する。
3. repository variable `ANALYTICS_BACKEND_URL=https://analytics.tomokichidiary.com` を設定して API をデプロイする。
   管理画面の週次・月次・期間指定・推移・再集計が表示されることを確認する。
4. 旧収集の停止：repository variable `ANALYTICS_ENABLED` を `0` にする（全 analytics-* workflow が止まる）。
   D1 の analytics_* テーブル、GitHub の analytics environment secret は削除しない。

## 戻し方

- 表示を D1 に戻す：`ANALYTICS_BACKEND_URL` を空にして API を再デプロイ。
- 旧収集を再開：`ANALYTICS_ENABLED=1`。停止中の欠けは analytics-collect の手動実行（31日以内ずつ）で埋める。

旧データ・旧テーブルの削除、旧 secret の削除は新基盤の稼働確認後に別途承認を得て行う。
