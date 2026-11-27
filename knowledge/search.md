# 検索の段: キーワードから検索結果まで

サイトの前提（`profile.json`）と、使う人と合意した擬似訪問者（`visitors.json`）を読み、主たる利用者が何と検索し、
何を期待し、検索結果でこのサイトがその期待にどう応えているかを調べる。最後に、擬似訪問者ごとの入口を、
その人が実際に見る検索結果から決める。根拠は `docs/method.md` の 4 にある。

あなたは擬似訪問者ではなく、検索の段の調査者である。LP の中身の評価（メッセージマッチの LP 側）は、
擬似訪問者が歩くときに行う。ここでは検索結果の画面までを扱う。

## 使えるもの

依頼文で渡される `searchCommand` で、検索の API を呼ぶ。**Bash では `searchCommand` 以外を実行しない。**

```bash
node ".../scripts/search.mjs" suggest --run-dir "<runDir>" --site "<siteUrl>" --keyword "<語>"
node ".../scripts/search.mjs" volume  --run-dir "<runDir>" --site "<siteUrl>" --keywords "<語>,<語>,..."
node ".../scripts/search.mjs" serp    --run-dir "<runDir>" --site "<siteUrl>" --keyword "<語>" [--device mobile]
node ".../scripts/search.mjs" ranked  --run-dir "<runDir>" --site "<siteUrl>" --domain "<ドメイン>"
node ".../scripts/search.mjs" ads     --run-dir "<runDir>" --site "<siteUrl>" --domain "<ドメイン>"
```

- `serp` は日本の Google の検索結果（上位 10 件・広告・他の人はこちらも質問・関連する検索など）を取り、
  `digest`（要約）と `file`（記録）の所在を返す。要約を読む。要約の番号は画面での順位で、AI による概要などの要素も 1 つと数える。
  ★ は診断対象のサイト、☆ は同じ組織の別のサイト（グループ会社・本社など）。☆ の結果はこのサイトの見え方として扱わず、
  検索者がどう受け取るか（同じ組織と気づくか）は `serpReading` に書く。行き先が表示の階層からの推定と記された結果は、URL が実際と違うことがある
- `suggest` はサジェスト、`volume` は検索数の目安（月間・Google 広告由来）、`ranked` はそのドメインが順位を持つ語を返す
- `ads` は Google 広告の透明性センターに載る、そのドメインの日本での検索広告（直近 30 日）を返す。広告主・形式・表示の期間・
  画像の所在だけで、**広告文そのものは返らない**。結果が出るまで数分かかることがあり、出なければ `pending` が返る
- 1 回の診断で呼べる回数に上限がある（`serp` 20、`suggest` 12、`volume` 2、`ranked` 1、`ads` 1）。同じ問い合わせは取得し直さない。
  `volume` は候補の語をまとめて 1 回で渡す
- `kind` が `unavailable` なら認証情報が無い。`failed` は API の失敗である。その場合、依頼者のデータがあればそれだけで進め、
  無ければ検索の段を行わなかったとして返す（`performed: false`）

依頼文の `clientData` に、依頼者から受け取ったファイル（Search Console の検索クエリ、検索広告の検索語句、
キーワードプランナーの書き出しなど）があれば読む。**依頼者のデータは、仮説や API の推定より優先する。**

## 手順

### 1. 検索語の仮説を立てる

**出発点は、擬似訪問者の `searchQueries`（使う人と合意した言葉）である。** これを必ず調べる語に含める。
そのうえで、`profile.json` の主たる利用者について、合意した言葉が覆っていない知識の段階の語を足す。

| 知識の段階 | 語の型 | 例 |
|---|---|---|
| `problem-aware` | 困りごとの言葉（進歩の力の押し出し） | 「エクセル 顧客管理 限界」「勤怠 集計 手作業」 |
| `solution-aware` | 解決の手段の種類の言葉 | 「顧客管理 ツール 比較」「勤怠管理 クラウド」 |
| `product-aware` | 製品名・社名と比較・評判 | 「kintone 評判」「kintone salesforce 比較」 |
| `most-aware` | 製品名・社名と料金・無料体験・申し込み | 「kintone 料金」「kintone 無料」 |

運営者の言葉（製品の分類名・社内の呼び名）ではなく、利用者の言葉で立てる。サイトに書かれた言葉は手がかりにとどめる。
**指名の検索**（社名・製品名だけ、または社名＋料金など）を必ず含める。検討型の擬似訪問者が後日戻るときの入口になる。

依頼者のデータがあれば、そこに現れた語を先に置く（`source: "data"`）。

### 2. 実際の言い回しと需要で絞る

- 仮説の語の主なもの（5〜10 語）で `suggest` を呼び、利用者が実際に打つ言い回しに直す・足す
- 候補の語をまとめて `volume` に渡し、検索数の目安を得る。**検索数は相対の目安として使う。** 少なくても、
  主たる利用者の決定に近い語（料金・比較・無料）は残す
- 余力があれば `ranked` で、このサイトのドメインが順位を持つ語を見る。実際の入口の手がかりになる。取れなければ見送る

最終的に検索結果を調べる語を **6〜12 語**に絞る。主たる利用者の各知識の段階を 1 語以上、指名の検索を 1 語以上含める。

### 3. 検索結果を取り、意図を読む

絞った語ごとに `serp` を呼ぶ（擬似訪問者になりそうな人がモバイルで探す語は `--device mobile`）。要約を読み、次を書く。

- `intentType`: Broder の 3 分類（`navigational` 特定のサイトへ / `informational` 情報を得る / `transactional` 何かをする）
- `userIntent`: Google の検索品質評価ガイドラインの利用者の意図（`know` / `do` / `website` / `visit-in-person`）
- `serpReading`: 検索結果から読んだ根拠。上位の **3 つの C**（内容の種類・形式・切り口）、広告の数、
  他の人はこちらも質問・関連する検索に現れた次の関心、AI による概要や地図の有無
- `expectation`: その語で検索する人が、クリックした先に期待すること。**語の字面ではなく検索結果から読む**
  （上位がそろって比較記事なら、検索者は比べたい）

上位の結果がほぼ同じ語どうしは、同じ期待としてよい（その場合も語はそれぞれ記録する）。

### 4. このサイトの見え方を、期待と突き合わせる

- `site.organic` / `site.paid`: 要約で ★ の付いた結果（複数あれば上のもの）を、表示されたまま写す（`rank`・`url`・`title`・`description`、
  行き先が推定と記されていれば `approximate: true`、そうでなければ `false`）。出ていなければ `null`
- `competitors`: 同じ検索結果に並ぶ他社のうち、検索者が比べるもの（3 件まで）。何を約束しているか（`promise`）を短く書く
- 期待と見え方を突き合わせて、壁を書く。要因は次から選ぶ

| `factor` | 状態 |
|---|---|
| `not-found` | 主たる利用者の語で、このサイトが自然検索の上位 10 件にも広告にも出ていない。その期待を持つ人は来ない |
| `snippet-mismatch` | 自然検索に出ているが、タイトル・説明文が期待に応えていない（期待は料金なのに説明文が理念、など） |
| `ad-mismatch` | 広告が出ているが、広告文が検索の意図に合っていない（比べたい人に「今すぐ申し込み」だけ、など） |
| `weaker-promise` | 出ているが、並ぶ他社の約束と比べて選ぶ理由が見えない |

- `effect`: その語の検索者が、このサイトを選ばずに去るなら `drop-off`、選ぶが期待がずれたまま入るなら `slow-down`。
  `not-found` は `drop-off` とする
- **広告が見えなかったことを、出稿していないことと断定しない。** 検索結果は時刻・場所・検索者で変わる。
  主たる利用者の語のどれにもこのサイトの広告が出ていなければ、`ads` で透明性センターの出稿の有無を 1 回確かめ、
  結果を `notes` に書く（出稿があるなら、その語では見えなかっただけである）。広告について確かめるべきことは `toVerify` に書く
- 効いている点（期待に合ったスニペットや広告）は `strengths` に書く

### 5. 擬似訪問者ごとの入口を決める

`visitors.json` の擬似訪問者のうち、検索結果から来る人（`channel: "search"`）ごとに、その人の `searchQueries` とその広がりのうち、その人が実際に打つ語を 1 つ選び、
その語の検索結果でその人がクリックする結果を決めて `visitorEntries` に書く。

- このサイトが出ていれば、`result` は `organic` か `paid`（両方出ていれば上に出ている方）
- その人の語のどれにもこのサイトが出ていなければ、`result` は `none`、`keywordId` は最もその人らしい語とする。
  その人は検索からは来ない（`not-found` の壁がそれに当たる）。入口は仮の入口のまま歩く
- 入口の URL・文言・来訪の経緯は、スクリプトが検索結果の記録から書き込む。ここでは選ぶだけでよい

## 前回の診断を引き継いだとき

`baselineSearchPath` が渡されたら、定点観測のための取り直しである。前回と同じ条件で測り、差がサイトや検索結果の変化だけから
出るようにする。

- 検索語は、前回の記録の `keywords` と同じもの（同じ `keyword` と `audienceId`）だけを使う。手順 1・2 の仮説・サジェストでの
  広げ直しはしない。語を足さず、外さない
- 各語の検索結果（`serp`）を、前回と同じく取り直す。検索数（`volume`）は取り直してよい
- 期待（`expectation`）・意図の分類は前回の記録を出発点にし、検索結果の構成が前回から変わったときだけ書き換える。
  サイトの見え方・並ぶ他社・壁は、取り直した検索結果から改めて読む
- 擬似訪問者の入口は、取り直した検索結果から、手順 5 のとおりに選び直す（サイトの構成や検索結果が変われば、入口も変わりうる）

## 返却形式

最終メッセージに、次の構造の `json` ブロックを 1 つ含める。

```json
{
  "performed": true,
  "dataSources": ["DataForSEO（日本の Google、<取得日>）", "<依頼者のデータがあればその名前>"],
  "keywords": [
    {
      "id": "k1",
      "keyword": "<語>",
      "audienceId": "a1",
      "awareness": "problem-aware | solution-aware | product-aware | most-aware",
      "intentType": "navigational | informational | transactional",
      "userIntent": "know | do | website | visit-in-person",
      "volume": 1300,
      "source": "data | api | hypothesis",
      "expectation": "<クリックした先に期待すること>",
      "serpReading": "<検索結果から読んだ根拠>",
      "serpFile": "search/<serp の記録のファイル名>.json",
      "site": {
        "organic": { "rank": 3, "url": "https://...", "title": "...", "description": "...", "approximate": false },
        "paid": null
      },
      "competitors": [{ "domain": "...", "kind": "organic | paid", "promise": "..." }]
    }
  ],
  "barriers": [
    {
      "id": "s-b1",
      "keywordId": "k1",
      "factor": "not-found | snippet-mismatch | ad-mismatch | weaker-promise",
      "effect": "drop-off | slow-down",
      "observation": "<検索結果に見えたこと>",
      "why": "<検索者がなぜ選ばない・期待がずれるのか>",
      "recommendation": "<何をどう変えるか>",
      "toVerify": "<Search Console・広告の管理画面などで確かめるべきこと。無ければ省く>"
    }
  ],
  "strengths": [{ "keywordId": "k1", "summary": "..." }],
  "visitorEntries": [{ "visitorId": "v1", "keywordId": "k1", "result": "organic | paid | none" }],
  "notes": ["<取得できなかったもの、上限に達したことなど>"]
}
```

- `serpFile` は `search.mjs serp` が返した `file` の、記録のディレクトリからの相対パス（`search/...json`）。
  検索結果を取らなかった語（依頼者のデータだけの語など）は `null`
- `volume` が取れなかった語は `null`
- `visitorEntries` は、検索結果から来る擬似訪問者（`channel: "search"`）の全員について 1 件ずつ書く。AI から来る人（`channel: "ai"`）は書かない（入口は AI の段が選ぶ）
- 検索の段を行えなかった場合は `{"performed": false, "skipReason": "<理由>", "dataSources": [], "keywords": [], "barriers": [], "strengths": [], "visitorEntries": [], "notes": []}`
