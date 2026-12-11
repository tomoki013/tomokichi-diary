# docs

文書は「今どうなっているか」「なぜそうしたか」「調べて分かったこと」「これからやること」に分けて置く。1つの文書に混ぜない。

| 種類     | 置き場所                                          | 書き方                                                                                                       |
| -------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 今の説明 | 直下の `*.md`、`features/`、`design/`、`testing/` | 今の仕組み・手順だけを書く。変わったら書き換える。終わった作業の経緯は書かない（git とプルリクエストにある） |
| 判断     | `adr/`、`DECISIONS.md`                            | 決めたことと理由。後から覆したら新しい ADR か追記で残す                                                      |
| 分析     | `analysis/YYYY-MM-DD-*.md`                        | 調べた日付つき。書いた時点の記録として、後から書き換えない。結論が古くなったら新しい分析を足す               |
| やること | `TODO.md`                                         | まだ終わっていないことだけ。終わったら消す。分析から出たものは根拠の節を添える                               |

使わなくなった仕組みの文書は消す（git の履歴に残る）。

## 今の説明

| 文書                                                                                   | 中身                                                                               |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [ARCHITECTURE.md](ARCHITECTURE.md)                                                     | 層と依存、コマンド                                                                 |
| [DATA_MODEL.md](DATA_MODEL.md)                                                         | entity とテーブル                                                                  |
| [DEVELOPMENT.md](DEVELOPMENT.md)                                                       | 開発環境、秘密の入れ方                                                             |
| [TESTING.md](TESTING.md)、[testing/test-gap-analysis.md](testing/test-gap-analysis.md) | テストの方針、壊れたときの影響が大きい順のリスク表                                 |
| [RELEASE.md](RELEASE.md)                                                               | ブランチ、反映の順番、戻し方                                                       |
| [OPERATIONS.md](OPERATIONS.md)                                                         | エラーコードごとの対応                                                             |
| [SECURITY.md](SECURITY.md)                                                             | 公開面、秘密、データ保護                                                           |
| [ADMIN.md](ADMIN.md)                                                                   | 管理画面の使い方                                                                   |
| [OPERATOR_MCP.md](OPERATOR_MCP.md)                                                     | 管理用 MCP                                                                         |
| [MEDIA.md](MEDIA.md)                                                                   | 写真の保存と配信                                                                   |
| [EDITORIAL.md](EDITORIAL.md)、[WRITING.md](WRITING.md)                                 | ホームの選び方、記事の書き方                                                       |
| [analytics.md](analytics.md)                                                           | このサイトが送る計測と、Tomokichi Analytics の読み方                               |
| [AI_INSTRUCTIONS.md](AI_INSTRUCTIONS.md)                                               | コーディングエージェント向けの決まり                                               |
| [features/](features/)                                                                 | 機能ごとの仕様（収益化、アフィリエイト、画像の重複、公開パイプライン、場所の小話） |
| [design/design-system.md](design/design-system.md)                                     | デザインの基準                                                                     |

## 分析

| 文書                                                                                         | 中身                                                                                                                  |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [analysis/2026-12-10-analytics-deep-dive.md](analysis/2026-12-10-analytics-deep-dive.md)     | 検索・読まれ方・収益・計測のずれの分析（§0〜§89）。ここから出たやることは [TODO.md](TODO.md)                          |
| [analysis/2026-11-27-advertising-audit.md](analysis/2026-11-27-advertising-audit.md)         | 公開記事の広告枠と描画の調査                                                                                          |
| [analysis/2026-10-21-publication-performance/](analysis/2026-10-21-publication-performance/) | 記事公開パイプラインの所要時間の測定値（[features/publication-pipeline.md](features/publication-pipeline.md) が参照） |
