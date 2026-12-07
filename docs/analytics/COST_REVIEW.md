# コスト監査（2026-10-13）

月約700円の原因は未確定。billingEnabled=trueは確認できたが、課金SKU/請求明細にはアクセスしていない。既存exportや履歴を削除/停止しない。

## 参照できた証拠

- 162 GA4 daily tables: logical 73,817,988 bytes、physical 5,563,444 bytes。
- GSC 3 tables: logical 22,139,773 bytes、physical 2,506,116 bytes。合計約96 MB logical / 8 MB physical。
- region-us TABLE_STORAGEは権限拒否。その後tables.get metadataで上記を集計（rawはGit除外.artifactsだけ）。将来のstorage増大やdatasetのbilling modelは未確認。
- JOBS_BY_PROJECTの30日履歴: SELECT 272件 / billed 2,279,604,224 bytes、INSERT 120件 / 83,886,080 bytes、SCRIPT 60件 / 713,031,680 bytes、LOAD 31件。script parent/childを含むので行を足して請求額とみなさない。exportによるINSERT/SCRIPTと旧集計を区別する追加調査が必要。
- 7日分dry run（10月4〜10日）: GA4 4,998,832 bytes、GSC site 361,518 bytes、URL 2,542,815 bytes、GA4 table metadata 10,485,760 bytes、GSC ExportLog 11,857 bytes。dry run値は推定processed、料金請求の最小単位とは異なる。

これらだけでは700円の根拠にならない。無料枠は請求account全体での使用にも依存する。推測でstorage/query/streamingを原因と決めない。

## 管理者の確認

[Cloud Billing Reports](https://console.cloud.google.com/billing)で対象月・project=tomokichidiary-analyticsに絞り、service→SKUで分解。BigQuery Analysis、active/long-term storage、streaming insert、その他サービス、credits・税・currencyを確認。GA4 daily/streaming設定とGSC bulk export設定を読むだけにする。billing exportがある場合は、そのdatasetでSKU別cost/credits集計。現在このprojectで参照したdataset一覧にbilling exportはない。

再確認用の読取SQL（jobUser + メタデータ参照権限が必要）:

```sql
SELECT job_type, statement_type, parent_job_id IS NULL AS root_job,
       COUNT(*) AS jobs, SUM(total_bytes_processed) AS processed_bytes,
       SUM(total_bytes_billed) AS billed_bytes, SUM(total_slot_ms) AS slot_ms
FROM `tomokichidiary-analytics.region-us.INFORMATION_SCHEMA.JOBS_BY_PROJECT`
WHERE creation_time >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 30 DAY)
GROUP BY job_type, statement_type, root_job;
```

permission不足ならConsoleでBilling Account Viewer/BigQuery Resource Viewerを持つ管理者に確認を依頼する。収集SAにbilling権限を足さない。

## 新集計の制約

suffix/day partitionのbounded query。通常直近7日、backfill max31日。jobごとのmaximumBytesBilled既定1GB、設定は10MB〜10GB内のみ。日次3集計+availability（GA4 metadataとGSC logをnamespace別に2回）+期間unique用1query。期間uniqueは最大186日の必要列だけを読む（90日と前90日、または任意93日と前93日）。10/4〜10/10を終端にした期間queryはdry run 41,152,130 bytes、12windowsの実取得も成功。週次/月次レポートはD1のみ。クエリ数の最低課金、Actions無料枠、D1 read/write/storage使用量も監視する。

`pnpm exec tsx scripts/analytics/run.ts --start 2026-10-04 --end 2026-10-10 --dry-run` は書き込みなし。BigQuery最大課金量は[maximumBytesBilled](https://docs.cloud.google.com/bigquery/docs/best-practices-costs)で制限し、料金自体は[公式料金](https://cloud.google.com/bigquery/pricing)とBilling明細で確認する。expiry変更・table削除・export停止はこの実装に含めない。

## 棚卸し（2026-11-27）

直近の日次収集（2026-11-27 02:19 JST）のdry run推定：GA4 33.2MB、ga4_experience 31.3MB、ga4_entry 37.3MB、GSC site 0.4MB、GSC URL 3.0MB、GA4 availability 10.5MB（メタデータ読取の最小課金）、期間人数 **234.0MB**。合計約350MB/日、月約10.5GB。BigQueryのクエリ無料枠（月1TB）の約1%で、クエリ料金は発生していない見込み。月約700円の原因は依然として請求明細（SKU別）でしか確定できない。ローカルのgcloudはPython 3.9で起動しないため、今回もJOBS_BY_PROJECTは読めていない。

削減したもの：

- 期間人数から90日・前90日のウィンドウを外した（毎日186日分を読んでいた）。最も古い読取は前々月の初日（約60〜90日）になり、この1本の読取量は概ね半分。90日の人数が必要なときは「期間人数を集計」で取得する。
- 収集前の dry run ステップを削除。各ジョブの実際の処理・課金バイト数をログに出す。
- AdSense・週次/月次レポートの別workflow（毎日・毎週それぞれ install と build）を日次収集ジョブの後続ステップに統合。順序の入れ替わりもなくなった。
- 直近の未公開日を毎回 `ANALYTICS_INCOMPLETE_EXPORT` にしていた誤警報を止めた（取得状況の画面とMCPの `statuses` で本当の欠けが見えるようにするため）。

変えていないもの：GA4のエクスポート設定・テーブルの保存期間・D1の日次ペイロード（GA4は1日約190KB。管理画面・MCPは必要な粒度だけSQLiteで取り出しているため、Workerが全量を解析することはない）。

## D1 読み取り（2026-12-07）

2026-12-05〜06 にアカウント共有の D1 無料枠（1日500万行読み取り）を使い切った。主因は ChatGPT の `get_analytics_dashboard` の連続呼び出し（10分で23回など）。1回あたり約20万行を読んでいた。内訳は `queryPage` の gsc_url 全行の `json_each` で、同じ CTE を3回評価していた。さらに `read(grains)` も週ごとに全行を走査していた。

対策は2つ。

- `queryPage` の CTE を `MATERIALIZED` にして、評価を1回にした。
- 完成した dashboard の答えを `analytics_view_cache` に保存し、同じ質問には再利用する。キーは期間・記事・limit・offset。`analytics_status` が変わるか1時間経つまで使い回す。ヒット時の読み取りは status 数行とキャッシュ1行で済む。保存に失敗しても答えは返す。512KB を超える答えは保存しない。

### 続き（同日、0039）

上の対策のあとも 12/7 15時台に `read` が1時間に221回動き、約186万行を読んで上限に達した。キャッシュのキーに offset が入るので、ページを進めるたびに全部を計算し直していた。さらに `read(grains)` は D1 が `json_each` の要素を1行ずつ数えるため、検索語を含む日の全要素を毎回読んでいた。

変えたこと：

- `analytics_days.summary`：日を保存するときに、ダッシュボードが読む grain（site/page/experience/outbound/device/entry/search_type）だけに絞った写しを同じ行に置く。読み取りは1日1行になる。0039 で既存の日も埋める（1回だけ、全日の要素数ぶん読む）。
- `analytics_query_snapshots`：URL×検索語の一覧を、期間ごとに1回だけ両期間から集計し、400行ずつの部分に分けて保存する。ページ・記事指定・`querySummary` はこの部分を1〜数行読むだけ。どの収集日から作ったか（gsc_url の日付と取得時刻）を版として持ち、再収集があれば作り直す。TTL では作り直さない。
- `analytics_guard`：一覧の作り直しは UTC 1日8回まで、同じ一覧の作り直しは同時に1つだけ。上限や作成中のときは前の一覧を `stale: true` で返し、前の一覧が無ければ 429/503 と `Retry-After` を返す。D1 の上限エラー（7500）は `ANALYTICS_D1_LIMIT` と翌 00:00 UTC までの `Retry-After` にする。
- 分析の読み取りは API で1分30回まで（`ANALYTICS_RATE_LIMITER`、namespace 3004）。
- `sections` を本当に効かせた。入れなかった部分の読み取り（検索語の一覧・記事名）はしない。

ローカルの workerd D1（本番と同じ数え方）で、11月（前月10月つき、URL×検索語 約3,300件/月、gsc_url 1日約1,600要素）を測った値：

| 呼び出し                                       | 変更前 rows_read |                    変更後 rows_read |
| ---------------------------------------------- | ---------------: | ----------------------------------: |
| dashboard 1回（limit 100）                     |          153,420 | 324（一覧の初回作成時だけ 188,740） |
| 同じ dashboard をもう1回（キャッシュなし）     |          153,420 |                                 324 |
| queries の次のページ                           |          153,420 |                                 324 |
| 記事1本                                        |          153,420 |                                 324 |
| 検索意図の集計（`sections: ["querySummary"]`） |     （無かった） |                                 324 |
| 概要だけ（`sections: []`）                     |     （無かった） |                                 253 |
| queries 34ページ全部                           |        5,216,280 |                              10,776 |
| 答えのキャッシュがヒット                       |                2 |                                   2 |
| 0039 の埋め戻し（1回だけ）                     |                — |               153,428（同じ61日分） |

一覧の作り直し1回は変更前の dashboard 1回とほぼ同じ量を読む（集計のための並べ替えも数えられる）。上限8回で最悪約150万行。
