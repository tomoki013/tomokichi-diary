# アフィリエイトのレポートファイルの受け取り（Trip.com）

Trip.com には実績 API が確認できていないため、管理画面からダウンロードした Excel の原本を Operator MCP で受け取り、分析基盤（Tomokichi Analytics）の既存の取り込みに渡します。検証・正規化・保存は分析基盤が行い、この Worker は転送だけをします。原本・状態の置き場所と検証の中身は分析基盤の `docs/PROVIDERS.md`（Received report files）。

API や定期配信が使えるようになったら、差し替えるのは「受付」と「送信」だけです。

## 流れ

```
create（受付・30分）→ 元ファイルを送る → finalize（検証し、Trip.com は通ればそのまま取り込む）→ BigQuery → 集計に反映
```

| MCP ツール                         | 必要な許可         | 入力                                                                                                                                                     | 出力                                                                     |
| ---------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `create_affiliate_report_upload`   | `reports`・`write` | `provider`(tripcom/agoda/klook) `reportType`(下の表) `periodStart` `periodEnd` `basis?` `scope` `acquisitionMethod`(muse/manual) `fileName` `sizeBytes?` | `uploadId` `expiresAt` `transfer.uploadUrl` `transfer.maxBytes` `status` |
| `upload_affiliate_report_file`     | `reports`・`write` | `uploadId` `contentBase64`                                                                                                                               | `receivedSize` `sha256` `status`                                         |
| `finalize_affiliate_report_upload` | `reports`・`write` | `uploadId` `expectedSha256?`                                                                                                                             | `status` `reasons` `records` `money` `hashVerified`                      |
| `get_affiliate_ingestion_status`   | すべて             | `uploadId`                                                                                                                                               | 上と同じ＋`reflection`                                                   |
| `get_affiliate_collection_status`  | すべて             | `provider?`                                                                                                                                              | 種類ごとの最終成功・取得済みの最終日・`missing`・直近の受付              |

`uploadId` が受付と取り込みの両方の ID です。レポートの送信だけなら、接続先を `https://operator-reports.tomokichidiary.com/mcp` にします。この接続では記事・広告・設定の変更はできません。

## 送り方

- **A 直接転送**：ファイルのバイト列をプログラムで Base64 にして `upload_affiliate_report_file` に渡せる場合だけ。文字起こし・再生成したものを送らない。
- **B ブラウザ**：`transfer.uploadUrl`（`https://operator-reports.tomokichidiary.com/upload?id=…`）を開き、ファイル選択で送る。Cloudflare Access で本人のログインが要ります。
- **どちらもできないとき**：自動化を止め、管理画面「その他 → アフィリエイト」の手動の取り込みを使う。

`expectedSha256` は元ファイルから計算した値です。受信側の `sha256` を写して渡すと照合の意味がなくなります。計算できなければ省略します（`hashVerified: false` のまま、本人が確定すれば取り込めます）。

## 状態と次の対応

| `status`                    | 意味                                     | 次の対応                                                                                       |
| --------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `awaiting_upload`           | ファイル待ち                             | 30分以内に送る                                                                                 |
| `uploaded`                  | 受信済み                                 | finalize を呼ぶ                                                                                |
| `validating` / `committing` | 処理中                                   | 少し待って状態を読む。3分たっても変わらなければもう一度呼ぶ                                    |
| `preview_ready`             | 問題なし。自動では取り込まない           | `expectedSha256` を付けてもう一度 finalize、または管理画面で確定                               |
| `needs_review`              | 確認が必要（`reasons`）                  | 本人が確認して確定、または取り直す                                                             |
| `succeeded`                 | BigQuery に保存済み                      | `reflection: reflected` で集計にも反映済み。`duplicateOf` があれば取り込み済みの同じファイル   |
| `failed`                    | 取り込んでいない。以前のデータはそのまま | `reasons` を直して受付からやり直す（`IMPORT_FAILED` はもう一度 finalize すれば取り込み直せる） |
| `expired`                   | 期限切れ                                 | 受付からやり直す                                                                               |

呼び出しの成功・受信の成功・保存の成功・集計への反映は、別々の状態です。

## 決めていること

- **Trip.com は本人の確定なしで取り込む**（2026-12-23 本人判断。分析基盤の設定 `auto_commit`）。送信元の SHA-256 が一致し、確認する理由が残らないファイルだけ、finalize がそのまま取り込む。確定の操作を MCP に出したのではなく、条件を満たすかはサーバーが決める。未対応のステータス、別サイト、列の変化、調整の行などは今までどおり止まり、管理画面で確認する。形式が未確認の提携先は設定に書いても取り込まない。
- **booking と commission は足さない。** 同じ予約IDの1件にまとまり、報酬額は commission から入る。booking に報酬の列がないのは正常で、自動の取り込みは止めない。commission に調整の行（マイナス、`Type` が `base` 以外、同じ予約の2行目）があると `ADJUSTMENT_LINES` で止まり、確定もできない。以前 `REPORT_TYPE_UNSUPPORTED` で保管したファイルは、もう一度 finalize すれば検証される。
- ファイルに無い予約を取り消しとみなさない。未取得は `missing` で、0件ではない。0件のレポートは、同じ期間に取り込み済みの予約があるときだけ止める。
- 期間は Trip.com の表示どおり GMT+8 の日付。1回最大3か月、commission は月単位。実行時刻（JST）とは別。
- MCP・操作ログ・通知に、予約番号・明細・ファイルの中身を出さない。明細の見本は管理画面だけ。

## Muse への引き継ぎ（受け入れ試験が終わるまで本番の定期実行をしない）

1. MCP の接続先を `https://operator-reports.tomokichidiary.com/mcp` にしてつなぎ、パスキーでログインする。
2. `get_affiliate_collection_status` で `missing` を読み、取得する期間を決める。
3. Trip.com の管理画面で期間とサイトを選び、画面の表示と一致することを確かめて Excel をダウンロードする。ログイン・MFA・CAPTCHA・画面の変更に当たったら、回避せずに止める。
4. 受付 → A か B で送信 → finalize → 状態の確認。
5. 失敗・期限切れ・確認待ちのときだけ、本人に通知する。通知に入れるのは提携先・種類・期間・`uploadId`・`status`・`reasons[].code`・次の対応だけ。

取得の時刻の案（JST、未承認）：booking は毎週木曜 15:00、commission は毎月6日 15:00。週次・月次の分析より前に終わらせる。

## 提携先とレポートの種類

ツール・送信画面・保管先は全提携先で共通。種類と対応範囲の表は分析基盤の `internal/app/reports.go` の1か所にある。

| provider | reportType                       | 画面で選ぶもの                                          | 対応                                                                                                                                       |
| -------- | -------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| tripcom  | booking / commission             | Booking Report / Commission Report                      | 検証を通れば自動で取り込む                                                                                                                 |
| agoda    | booking / departure / commission | Reports の Booking Date / Departure Date / Payment Date | 検証と内容の確認だけ（`FORMAT_UNVERIFIED`）。画面の CSV は集計（Metric/Value）で `INVALID_REPORT` になる。予約ごとの明細が出せるかは未確認 |
| klook    | ticket                           | チケット一覧（現行 AID に絞る）                         | 同上。実物の列名は確認済み（0件の CSV。一度に約190日、日付の種類は選べない）                                                               |
| klook    | monthly                          | 月次レポート（画面に Export が無い）                    | 原本の保管だけ（`REPORT_TYPE_UNSUPPORTED`）                                                                                                |

Agoda と Klook は、空でない実物で列・キー・状態・通貨・日付を確かめ、本人が承認したら取り込めるようにする。保管済みのファイルはもう一度 finalize すればよい。どの提携先の失敗も、ほかの提携先の受付を止めない。

## 実証の状況（2026-12-23）

| 項目                                                                                     | 結果                                                                                       |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| ダミー Excel を A・B の両方で受付から検証まで送る（手元で MCP・API・分析基盤をつないで） | 送信元と受信側の SHA-256 が一致、400件を検証                                               |
| Muse がファイルを送れるか                                                                | 本番で2件（予約・報酬）とも成功、SHA-256 一致                                              |
| Trip.com の実ファイル                                                                    | 予約・報酬とも列を確認し、手元で全行を読めた。報酬の確定・取消・マイナス行の実例はまだない |
| 本番での動作                                                                             | 予約レポートは取り込みと集計まで確認済み                                                   |
| Trip.com の利用条件で自動操作が認められるか                                              | 回答待ち                                                                                   |

## 有効にする順番と戻し方

分析基盤の `docs/OPERATIONS.md`（Received report files）の順に、分析基盤 → API → MCP → 管理画面。D1 のマイグレーションはありません。分析基盤が未対応の間、ツールは「まだ有効になっていません」と答えます。

止めるときは[管理用 MCP の緊急停止](../OPERATOR_MCP.md#緊急停止)の手順でその接続先を閉じます。戻すときは各 Worker を直前のバージョンに戻します。`reports`・`write` で許可した接続は、戻したあとは読み取り専用として動きます。
