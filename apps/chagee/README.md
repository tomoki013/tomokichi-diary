# CHAGEE日本語ガイド（非公式）

`chagee.tomokichidiary.com` — 上海でCHAGEEにハマった「ともきちの旅行日記」がお送りする非公式CHAGEE日本語サイト。

旅行ブログとは別のサイト（[ADR 0010](../../docs/adr/0010-chagee-guide-separate-site.md)）。同じリポジトリにあるが Worker は専用で、データベースは持たず、`@tomokichi/*` パッケージは import しない。

| 置き場所                         | 中身                                                                     |
| -------------------------------- | ------------------------------------------------------------------------ |
| `content/*.json`                 | メニュー・店舗・最新情報・体験レポートへのリンク                         |
| `public/media/photos/`           | 写真（`/media/photos/*` で配信）。元の画像は `media/`                    |
| `src/lib/order-guide.ts`         | 国別の注文ガイド（運営者が実際に注文した国だけ `ready: true`）           |
| 旅行ブログ（tomokichidiary.com） | 体験レポート・コラムの本文。このサイトは `columns.json` でリンクするだけ |

## 開発

```bash
pnpm install
pnpm --filter @tomokichi/chagee dev            # http://localhost:4321
```

デプロイと secret の操作は `cf`。Worker の設定は `cloudflare.config.ts`。Astro の Cloudflare アダプター（15 以上）がこのファイルを読み、`astro build` が `.cloudflare/output/v1/` に書いたものを `cf deploy --prebuilt` が配信する。

## 内容を更新する

1. `content/*.json` を編集する（メニューの評価・感想は `tasted: true` のときだけ書ける）
2. `pnpm --filter @tomokichi/chagee test` — 書き方の誤りと、写真の置き忘れを見つける
3. `pnpm --filter @tomokichi/chagee run deploy` — 反映（テストが落ちると止まる）

写真は `media/` に置いて `media:build`。`public/media/photos/` に `<name>-480.webp` と `<name>-735.webp` ができるので、いっしょにコミットする。1年キャッシュされるので、差し替えるときは名前を変える。

### 情報の書き方のルール

- 体験していないことは書かない。未確認の項目は `null` にすると画面に「未確認」と出る
- `checkedAt` は公式情報か現地で確かめた日。不明なら `null`
- 最新情報は `verificationStatus`：`official`（公式発表）/ `reported`（報道、出典必須）/ `unverified`（噂・未確認、警告付きで表示）

## お問い合わせフォームを開く

設定が揃うまでフォームは「準備中」と表示し、POST は 503 を返す（fail closed）。

1. 共通お問い合わせ基盤に project `chagee-guide` を登録する
2. `cloudflare.config.ts` に `INQUIRY`（`tomokichi-admin-core` の `Intake`、`props.projects: ["chagee-guide"]`）と `CONTACT_RATE_LIMITER` を追加し、`TURNSTILE_SITE_KEY` を入れる
3. `pnpm exec cf workers secrets update TURNSTILE_SECRET_KEY --worker chagee-guide --type secret_text` と `IP_HASH_SALT` を設定する（値は対話プロンプトで入れる）
