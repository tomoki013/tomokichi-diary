# 収益化記事の拡充（2026-12）

2026-12-15 作成。「収益化記事の拡充・コンテンツ戦略 実行指示書」の Phase 1 と下書き作成の記録。**公開・既存記事の公開版への反映・削除・URL変更はしていない。** 書いたものはすべて本番 D1 の下書きで、所有者の確認待ち。

## 1. 棚卸し

- 本番 D1 の記事は 158 件。公開 138 件、下書き 20 件。
- 公開中の 100 件に未公開の変更がある（大半は 2026-11-30 前後の本文・広告位置の見直し）。既存記事の本文には今回手を入れていないので、所有者の未公開変更はそのまま残っている。
- `export/` は 2026-11-10 で止まっている。旅行記の本文は D1 の最新版（`get_article`）で読んだ。
- 一次情報は、本人の旅行記（D1）、`export/knowledge/travel-facts.json`（15件）、旅程記事 `europe-itinerary` の実費。別の旅行メモは見つからなかった。
- **アクセス解析と検索語のデータは取れていない。** 使える接続は `recollect_analytics`（再集計）だけで、ページ別の PV・検索語・流入 URL を読む手段がなかった。検索ボリュームも測っていない。下の「狙う検索」は記事の中身から見た想定で、実測ではない。

## 2. 最終一覧

| 候補 | 判断 | 記事（slug） | 狙う検索（想定） | 優先 | 紹介枠 | 状態 |
| --- | --- | --- | --- | --- | --- | --- |
| A-1 バルセロナ→マドリード | 統合 | spain-high-speed-rail | バルセロナ マドリード 移動 / 高速鉄道 違い | S | Omio | 下書き rev2 |
| A-2 マドリード→トレド | 新規作成 | madrid-to-toledo | マドリード トレド 行き方 / 日帰り | S | Omio | 下書き rev1 |
| A-3 高速鉄道3社比較 | 統合済み | spain-high-speed-rail | Renfe Iryo Ouigo 違い | S | Omio | 下書き（前回作成） |
| A-4 Ouigo | 統合 | spain-high-speed-rail | Ouigo スペイン | A | Omio | 同上 |
| A-5 高速鉄道ガイド | 統合 | spain-high-speed-rail | スペイン 高速鉄道 乗り方 | A | Omio | 同上 |
| A-6 サンツ駅 | 統合 | spain-high-speed-rail | サンツ駅 高速鉄道 改札 | — | — | 同上 |
| A-7 AVANT | 統合 | madrid-to-toledo | AVANT トレド | — | Omio | 同上 |
| A-8 Omio 手数料 | 統合済み | omio-reservation | Omio 手数料 | — | Omio | 下書き rev16（前回） |
| B-1 パリ→バルセロナ | 新規作成 | paris-to-barcelona | パリ バルセロナ 移動 | A | Trip.com＋Omio | 下書き rev2 |
| B-2 アテネ→サントリーニ | 新規作成 | athens-to-santorini | アテネ サントリーニ 行き方 | A | Trip.com | 下書き rev1 |
| B-3 鉄道かLCCか | 統合 | paris-to-barcelona | ヨーロッパ 鉄道 飛行機 比較 | B | — | 同上 |
| C-1 カッパドキア気球 | 新規作成 | cappadocia-balloon-booking | カッパドキア 気球 予約 / 満席 | S | なし（提携先なし） | 下書き rev1 |
| C-2 上海ディズニーのチケット | 保留 | — | — | — | — | 一次情報不足 |
| C-3 ナイトサファリ | 保留 | — | — | — | — | 一次情報不足 |
| C-4 セントーサのリュージュ | 保留 | — | — | — | — | 一次情報不足 |
| C-5 バトゥ洞窟＋ピンクモスク | 新規作成 | batu-caves-putra-mosque-day-trip | バトゥ洞窟 ピンクモスク 1日 | S | なし（提携先なし） | 下書き rev1 |
| C-6 バンコクの水上マーケット | 保留 | — | — | — | — | 一次情報不足 |
| C-7 アブシンベル | 保留 | howtoget-abusimbel-from-asuwan | — | — | — | 新しい一次情報なし |
| D-1 サントリーニの泊まる場所 | 保留（統合候補） | santorini-tourism | — | — | — | 既存記事と検索が重なる |
| D-2 Hotel Andre Latin | 保留 | — | — | — | — | 一次情報不足 |
| D-3 Petit Hostel Palacio Real | 保留 | — | — | — | — | 宿名が記録にない |
| D-4 そのほかの宿 | 除外 | — | — | — | — | 宿の記録がほぼない |
| E-1 バリ→ジャワの夜行バス | 保留 | — | — | — | — | 料金・時刻がない |
| E-2 上海のネット・eSIM | 保留 | — | — | — | — | 本人の体験が記録にない |
| E-3 チャンギ空港 | 保留 | — | — | — | — | 新しい一次情報なし |

本番 D1 の ID：

| slug | ID |
| --- | --- |
| spain-high-speed-rail | 01a27529-62c6-7e0c-bf65-17b8700042b0 |
| omio-reservation | 73b6b342-bee5-861d-9d18-2a3c46a50e93 |
| madrid-to-toledo | 01a27533-ac06-7da1-aadf-077ac021a1e3 |
| paris-to-barcelona | 01a27533-ad52-73dd-8556-c6df1db40a85 |
| athens-to-santorini | 01a27534-0602-7f6d-96e5-2450b696ce3f |
| cappadocia-balloon-booking | 01a27534-af22-7238-bee1-c4de3315e949 |
| batu-caves-putra-mosque-day-trip | 01a27534-b023-7725-96b3-eed0ce19f4b0 |

本文の控えは `drafts/<slug>/body.md`、紹介枠の案は `drafts/<slug>/placements.json`。

## 3. 統合・保留・除外の理由

- **A-1・A-4・A-5・A-6 を spain-high-speed-rail に統合。** バルセロナ→マドリードで本人が持つ情報（Ouigo 19ユーロ、サンツ駅の改札と手荷物検査）は 3社比較の記事とまったく同じで、別記事にすると同じ話が2本になり検索で食い合う。代わりに飛行機・バスとの比較の節を足した。
- **A-2 は独立。** 「トレドへの行き方・日帰り」は 3社比較とは検索の意図が違い、本人の記録（AVANT 往復11.10ユーロ、展望台まで歩いて1時間、バス2.5ユーロ、駅まで30分）が十分ある。A-7（AVANT）はここに入れた。
- **B-3 を B-1 に統合。** 本人がヨーロッパで鉄道と飛行機の両方を使ったのはこの旅だけで、一般論の比較記事を書けるほどの一次情報がない。パリ→バルセロナの記事の中で比べた。
- **B-1・B-2 は、本人が使っていない手段（TGV、フェリー）を「使っていない」と明記し、所要時間は公式・予約サイトの案内だけを書いた。**
- **C-2 上海ディズニー：** 旅行記にチケットの買い方・料金・入園方法の記録がない。チケット記事の核が書けない。
- **C-3 ナイトサファリ／C-4 リュージュ：** 旅行記ではどちらも1段落（夕食→トラム→ショー、朝のリフトと下り）。料金・予約方法・所要時間がなく、レビュー記事にすると記録にない描写を足すことになる。
- **C-6 水上マーケット：** 本人はツアーではなく、ローカルバスでタリンチャン水上マーケットへ行っている（運河ツアー100バーツ）。「バンコク 水上マーケット ツアー」の意図とずれるうえ、バスの番号や乗り場の記録がない。
- **C-7 アブシンベル／E-3 チャンギ：** 既存記事を上回る新しい一次情報がない。書き直しは見た目を変えるだけになるので見送った（既存記事の未公開変更にも触れていない）。
- **D-1 サントリーニの泊まる場所：** 既存の santorini-tourism（フィラ・イア・イメロヴィグリの違い）と検索が重なる。泊まったホテル名も記録にない。
- **D-2・D-3：** Hotel Andre Latin は旅程記事に「4泊65,708円」とあるだけで、部屋・立地の感想がない。マドリードのホステルは名前が旅行記に出てこない（王宮とモンターニャ公園のすぐ横、Cercanías の駅が近いことだけ）。
- **E-1 夜行バス：** 車内の快適さ、寒さ、フェリー、深夜の休憩は記録にあるが、料金・出発と到着の時刻・予約方法がない。検索する人がいちばん知りたいところが空く。
- **E-2 上海のネット：** 本人の体験が記録にない。調べた情報だけの記事になるので見送った。

## 4. 本人に聞きたいこと（答えがあれば保留を解ける）

1. 上海ディズニーのチケットはどこで、いくらで買ったか。入園時に困ったことはあったか（C-2）
2. ナイトサファリのチケットの買い方と料金、トラムの待ち時間（C-3）
3. セントーサのリュージュの料金・乗った回数・チケットの種類（C-4）
4. タリンチャン水上マーケットへのバスの番号と乗った場所、運河ツアーの申し込み方（C-6）
5. MTrans の夜行バスの料金、予約方法、出発と到着の時刻（E-1）
6. マドリードで泊まったホステルの名前と、泊まった感想（D-3）。Hotel Andre Latin の感想（D-2）
7. サントリーニで泊まったフィラのホテルの名前（D-1）
8. パリ→バルセロナとアテネ→サントリーニの航空券をどこで買ったか、航空会社（B-1・B-2。紹介枠の文言を「私はここで買った」にできるか）
9. カッパドキアの気球の料金（C-1）

## 5. 記事ごとの組み立て

型はそろえていない。比較が要る記事だけ表を入れた。

2026-12-15 本人の指摘で全記事を書き直した：冒頭のまとめ（結果を先に並べる段落・箇条書き）をやめ、タイトルの移動・予約の話を主に、その場所の観光は補足に。トレドの展望台の話は既存の howtoget-mirador-del-valle に任せてリンクだけにした。パリ→バルセロナは、鉄道の直通が1日1〜3本で、ほかはリヨンなどで乗り換えになることを先に書き、飛行機を主にした。

2026-12-16 本人の評価を受けて2回目の書き直し：

- タイトル・概要を、説明口調から「読者の疑問に答える」形に全記事変更。
- madrid-to-toledo は移動の実体験（実際どんな感じか）を前面に。予約の詳しい話は omio-reservation に寄せた。
- omio-reservation は「予約方法」を前面に（手順を先頭へ、トレドの帰りの便の選び方・駅の手荷物検査を追記、「まとめ」を削除）。分割のときに消えていた本文広告のマーカー body-test-v1・body-ad-b を後半に戻した（公開版とは位置が違う）。
- paris-to-barcelona に鉄道の運賃の目安（SNCF Connect の運賃カレンダーで直通片道99〜129ユーロ、2026年12月に調べた値）を追加。
- athens-to-santorini に荷物を預けた理由（格安の航空券で重量制限があり、超過料金より預けるほうが安い、帰りもアテネ空港に戻る）を追加。航空券の金額は本人に確認中。
- cappadocia-balloon-booking は「先に予約すべき」を前面に、予約前に確かめることの節を追加。

2026-12-16 3回目：

- madrid-to-toledo：本人の話から列車の体験（新幹線みたいな感じ、一瞬で着いた、充電とテーブルがあった）を追加。日時で値段が変わる話、Alsa バスの運賃（公式で片道5.58ユーロから）を追加。タイトルは本人が管理画面で変えたもの（「…｜実体験と帰りの列車で焦らないコツ」）をそのまま残した。
- spain-high-speed-rail：「実際に比べてみた」形に。Renfe（Omioのデータで27ユーロ〜・平均59ユーロ、当日平均77ユーロ）、Iryo（比較サイトで平均55ユーロ前後）、Vueling（公式で53ユーロ〜）、Alsa（予約サイトで21ユーロ〜・平均43ユーロ）を追加。Renfe・Iryo・Alsaのバルセロナ〜マドリードは公式に「いくらから」が出ていないので予約サイト・比較サイトの数字。日時で値段が変わる節と、Omioの写真つき card 枠 rail-compare（placements.json）を追加。
- omio-reservation：予約時の注意に「同じ区間でも日時で値段が変わる」を追加。
- athens-to-santorini：行きはエーゲ航空・7,420円（本人）。エーゲ航空はLCCではないがLight運賃は預け荷物なし・機内8kg（公式）。**帰りの航空会社（ヨーロッパの格安航空）と金額は本人の確認待ち。**

2026-12-16 4回目：

- 新規 athens-airport-luggage-storage（01a27dd8-1e6f-7d71-b272-0c415d1e9ea8、下書き）。本人の依頼。料金表の写真（Care4Bag、2025年5月31日まで有効の表）を書き起こし、本人の記録（小・3日17ユーロ、パスポートと引換証、夜に戻って受け取り空港泊）と、公式サイトの24時間営業を載せた。場所（到着階の出口1付近）は案内サイトの情報。提携先がないので紹介枠なし。
- athens-to-santorini → athens-airport-luggage-storage のリンクを追加。どちらも下書きなので、公開するときは2本一緒に出す。
- 公開後に足すリンク：airport-access-athens・greece2・greece3 → athens-airport-luggage-storage（既存記事の変更なので承認後）。

| 記事 | 先に出したこと | 表 | 写真（カバー／本文） |
| --- | --- | --- | --- |
| madrid-to-toledo | 列車とバスの比較、先に往復で取った切符 | 列車とバス | toledo-view ／ toledo-station、toledo-view |
| paris-to-barcelona | 鉄道は直通が少なく乗り換えが要る | 飛行機・TGV直通・乗り換えあり | casa-batllo ／ casa-batllo（この区間の写真が少ない） |
| athens-to-santorini | アテネ空港に3日17ユーロで荷物を預けた | 飛行機・高速船・フェリー | piraeus-marina-boats ／ 同、athens-bus-ticket-validator、athens-airport-baggage-storage-prices |
| cappadocia-balloon-booking | 迷っているうちに満席、14時半 | 予約までの流れ | cappadocia-sunrise-from-hot-air-balloon ／ balloons-in-cappadocia、同 |
| batu-caves-putra-mosque-day-trip | 回った順番と乗り物 | 1日の流れ | バトゥ洞窟の入口 ／ 同、プトラモスクの外観、ラマダン中の案内 |
| spain-high-speed-rail（追記） | — | 鉄道・飛行機・バス | 変更なし |

カテゴリーはすべて「観光情報」。タグ・地域は既存のものだけを使った（新しく作っていない）。旅程はそれぞれの旅（西欧／大陸横断／東南アジア）に入れた。

## 6. 内部リンク

公開済みの記事にだけリンクを張った（下書き同士のリンクは、公開すると切れずにすむよう、公開後に足す）。

- madrid-to-toledo → spain6、omio-reservation、howtoget-mirador-del-valle
- paris-to-barcelona → spain1、europe-itinerary
- athens-to-santorini → airport-access-santorini、santorini-transportation、greece2
- cappadocia-balloon-booking → turkey2、turkey3
- batu-caves-putra-mosque-day-trip → batu-caves-guide、putra-mosque-guide、putra-mosque-ramadan-hours、malaysia3

公開したら足すリンク：

- spain-high-speed-rail のトレドの段落 → madrid-to-toledo
- madrid-to-toledo → spain-high-speed-rail
- spain6（トレドの旅行記）の冒頭近く → madrid-to-toledo
- spain1 → paris-to-barcelona、greece2 → athens-to-santorini、turkey2 → cappadocia-balloon-booking、malaysia3 → batu-caves-putra-mosque-day-trip（いずれも既存記事の変更なので、未公開変更を残したまま一文足す）

## 7. 紹介枠

使ったのは承認済みの3案件だけ。新しい提携申請はしていない。

| 案件 | ID | 使った記事 |
| --- | --- | --- |
| Omio 鉄道・バス | 01a14851-ad59-7951-9f26-33a8be41b6e3 | madrid-to-toledo（compact＋写真つき card）、paris-to-barcelona（text） |
| Trip.com 航空券・ホテル | 01a1484f-8fed-7918-ac06-13f8444335f8 | paris-to-barcelona（compact）、athens-to-santorini（compact＋text） |
| Agoda | 01a14851-e7ab-7ce2-8697-13e15c9788f1 | 使わない。リンクがバンコクの検索結果に固定されている |

- 紹介枠の設定（写真つき card を含む）は PR #239 を本番に出すまで保存できないので、`placements.json` に案だけ置いた。本文の `{{monetization:…}}` は設定を保存するまで何も表示されない。
- 航空券の購入先は記録にないので、Trip.com の文言は「比べる」にとどめ、「私はここで買った」とは書いていない。
- 提携先がないので紹介枠を置いていないもの：気球ツアー、バトゥ洞窟・ピンクモスクのツアー、フェリー予約、eSIM、テーマパークのチケット。提携できればここに枠を置ける。

## 8. 事実確認の状態

| 記事 | 本人の記録で確かめたこと | 外部の情報（出典） | 未確認 |
| --- | --- | --- | --- |
| madrid-to-toledo | 35分、往復11.10ユーロ・先に予約、メトロ2.1ユーロ、アトーチャの手荷物検査、駅から10分、展望台から駅まで30分 | Alsa のバス：直行約50分〜1時間半（alsa.com） | — |
| paris-to-barcelona | 20,920円、RER B 1時間、免税手続きなし、ブリュッセルで免税、L9S＋L5、11ユーロ | 直行便 1時間45分〜2時間（航空券サイト）、TGV INOUI 直通 約6時間半〜7時間弱・1日1〜3本、ほかは乗り換え（Rail Europe、SNCF Connect） | 航空会社 |
| athens-to-santorini | エーゲ航空、ピレウス、バス5.5ユーロと刻印、荷物3日17ユーロ、帰りのバス2ユーロ、搭乗券が消えた | 飛行機 50分前後、高速船 4時間半〜、フェリー 7〜9時間半（Ferryhopper、Direct Ferries） | — |
| cappadocia-balloon-booking | 14時半に満席、離れた発着場、4時50分、気球3つ、約1時間 | 2026年11月の強風による中止（Hürriyet Daily News、Türkiye Today） | 料金 |
| batu-caves-putra-mosque-day-trip | 10時半・次は11時台後半、15リンギット、バスは現金のみ、ラマダン中 9〜17時、T523 | — | 通常期の公開時間（既存記事に任せた） |
| spain-high-speed-rail（追記） | 駅まで歩けたこと | 飛行機 1時間20分前後（Vueling）、バス 7時間20分〜8時間（Alsa） | — |

外部の所要時間は時刻表の幅で、日によって変わる。公開前にもう一度確かめる。

## 9. ナレッジ

今回の下書きで使った本人の事実のうち、`travel-facts` にまだ無いものの候補（登録はしていない）：

- アテネ空港の荷物預かり：最小サイズ3日で17ユーロ（2025-06）、パスポートと引換証
- アテネの空港バス：シンタグマ発5.5ユーロ、車内で刻印が必要、抜き打ちの確認あり（2025-06）
- トレドのローカルバス：2.5ユーロ、先払い、タッチ決済可、ミラドール・デル・バイエ方面は1時間に1本（2025-02）
- パリ CDG からシェンゲン圏内への便では免税手続きができず、EU を最後に出る空港で行う（2025-02、ブリュッセルはカウンターでスタンプ→投函）

承認してもらえれば `propose_travel_facts` で登録する。

## 10. 公開の順番（案）

1. PR #239 をマージして本番に出す
2. 各記事の紹介枠を `placements.json` のとおり保存する
3. spain-high-speed-rail → omio-reservation（前回の分割）
4. madrid-to-toledo、paris-to-barcelona、athens-to-santorini
5. cappadocia-balloon-booking、batu-caves-putra-mosque-day-trip
6. 6章の「公開したら足すリンク」を既存記事に入れる

## 11. 公開後の見かた

- 公開から4週間後と8週間後に、記事ごとの表示回数・検索語・`affiliate_impression` と `affiliate_click` を見る。
- 検索語が既存記事と重なっていたら（例：トレドで spain6 と madrid-to-toledo が同じ語で出る）、どちらかに寄せる。
- 紹介枠のクリックが表示に対して低い記事は、compact と text の位置を入れ替える。
- 解析データを読む手段がまだないので、それを用意するのが先。
