---
name: webmarketing-review
description: 公開済みのウェブサイト（コーポレートサイト・サービスサイト・LP など）を、ウェブマーケティングの観点で診断し、問題と解決案を示す。主たる利用者が何と検索し何を期待するかを検索結果から読み、AI（ChatGPT・Gemini）に聞いたときの紹介のされ方を確かめ、そのうえで擬似訪問者（その日に行動する人・検討して後日戻る人）に、実際に見た検索結果から入ってサイトを辿らせ、検索の段からコンバージョンまでのどこで、なぜ離れるかを見つける。引数は診断する URL と、任意で依頼者が知っている前提（狙う顧客・成果など）や、依頼者から受け取ったデータのファイル（Search Console・検索広告の書き出し）。
argument-hint: <URL> [--no-search] [--no-ai] [--yes] [--baseline <前回の記録>] [--repeats <回数>] [前提のメモ] [データのファイル...]
allowed-tools: Bash, Read, Glob, Grep, Agent
---

# 公開サイトのウェブマーケティング診断

引数: `$ARGUMENTS`。

- 最初の `http(s)://` で始まる語が診断する URL
- `--no-search` があれば、検索の段と AI の段の両方を飛ばす（認証情報があっても有料の API を呼ばない。サイトの中のウォークスルーだけを行う）
- `--no-ai` があれば、AI の段だけを飛ばす（検索の段は行う）
- `--yes` があれば、設定の確認（手順 5）を飛ばす。対話できない実行（`claude -p` など）で使う
- `--baseline <ディレクトリ>` があれば、その前回の診断の設定（前提・擬似訪問者・検索語）を引き継いで、同じ条件で測り直す
  （定点観測）。前提と擬似訪問者を組み立て直さない
- `--repeats <n>` があれば、各擬似訪問者を歩かせる本数（既定 3。点のぶれの幅を測るため、互いに独立に歩かせる）
- 存在するファイルのパスは、依頼者から受け取ったデータ（`clientData`。Search Console の検索クエリ、検索広告の検索語句、
  キーワードプランナーの書き出しなど）。存在を `ls` で確かめる
- 残りが依頼者の伝えた前提（`brief`）。無ければ「なし」

手法と根拠は、このスキルの実体があるリポジトリの `docs/method.md` にある。要点:
前提・検索の段・AI の段・擬似訪問者の組み立て・歩行を、それぞれ別の主体が行う。擬似訪問者どうしは互いの結果を見ずに歩く。
前提と擬似訪問者の設定は、費用のかかる段より前に使う人とすり合わせる。
**あなたはオーケストレーターであって、調査者でも訪問者でもない。** 自分で検索やサイトを評価して壁を足さない。

## 実況

この手順は利用者のスレッドで動く。長くかかるため、各手順を終えるたびに、返ってきた中身を 1〜2 行で述べてから次へ進む。
組み立てた前提、調べた検索語とサイトの見え方、組み立てた擬似訪問者と入口、各訪問者の結末、まとめた問題の数を述べる。
憶測を述べない。

## 手順 1: 準備する

このスキルの実体のディレクトリから、リポジトリの根を求めて準備のスクリプトを呼ぶ。

```bash
SKILL_DIR="$(readlink -f "${CLAUDE_SKILL_DIR:-$HOME/.claude/skills/webmarketing-review}")"
node "$SKILL_DIR/../../scripts/prepare.mjs" --url "<URL>" [--baseline "<前回の記録のディレクトリ>"] [--repeats <n>]
```

- `kind` が `aborted` なら、`reason` と `missing` を伝えて終える
- `ready` なら、返る `runDir` / `knowledgeDir` / `visitCommand` / `searchCommand` / `searchAvailable` /
  `profilePath` / `searchPath` / `visitorsPath` / `productRoot` を以降で使う。以下、`$ROOT` は `productRoot` を指す

返る `baseline` が `null` でなければ（前回を引き継いだ）、前提と擬似訪問者の案は記録済みである。手順 2〜4 を飛ばして手順 5 へ進む。
`baseline.sameMethod` が `false` なら、前回と手法の版が違うことを利用者に伝える。

## 手順 2: 入口のページを取得する

```bash
node "$ROOT/scripts/visit.mjs" --run-dir "<runDir>" --url "<URL>"
```

`unreachable` なら、理由を伝えて終える。`visited` なら `digest` を次で使う。

あわせて、AI のクローラーの扱いを見るため、そのサイトの robots.txt を取得する（無料。結果は `robots.json` に残り、
AI の段の壁とレポートに使われる）。

```bash
node "$ROOT/scripts/visit.mjs" --run-dir "<runDir>" --url "<URL>" --robots
```

## 手順 3: サイトの前提を組み立てる

`Agent` で `webmarketing-review-profiler` を起動する。依頼文には次だけを書く。

```
knowledgeDir: <knowledgeDir>
runDir: <runDir>
siteUrl: <URL>
entryDigest: <手順 2 の digest>
visitCommand: <visitCommand>
brief: <brief>
```

返却テキストをそのまま記録に渡す。

```bash
node "$ROOT/scripts/record-profile.mjs" --run-dir "<runDir>" --url "<URL>" <<'RESPONSE'
<返却テキストそのまま>
RESPONSE
```

## 手順 4: 擬似訪問者の案を組み立てる

`Agent` で `webmarketing-review-caster` を起動する。

```
knowledgeDir: <knowledgeDir>
profilePath: <profilePath>
siteUrl: <URL>
brief: <brief>
```

```bash
node "$ROOT/scripts/record-visitors.mjs" --run-dir "<runDir>" --url "<URL>" <<'RESPONSE'
<返却テキストそのまま>
RESPONSE
```

## 手順 5: 設定を使う人とすり合わせる

**費用のかかる段（検索結果の API・AI の回答の API・歩行）より前に、前提と擬似訪問者の案を使う人に示し、合意してから先へ進む。**

検索の段を行う予定か（`--no-search` が無く、`searchAvailable` が `true` か `clientData` がある）で `--search-planned` を、
AI の段を行う予定か（`--no-search` も `--no-ai` も無く、`searchAvailable` が `true`）で `--ai-planned` を付けて、示す文面を得る。
合意を記録するときも、同じ判断で `--search` か `--no-search`、`--ai` か `--no-ai` を必ず付ける。行わないと記録した段では、
その段の API のコマンドは呼ばずに `refused` で終わり、その段の結果も記録できない。

```bash
node "$ROOT/scripts/show-proposal.mjs" --run-dir "<runDir>" [--search-planned] [--ai-planned]
```

- `--yes` が指定されていれば、示さずに、確認を飛ばしたことを記録して手順 6 へ進む

  ```bash
  node "$ROOT/scripts/record-agreement.mjs" --run-dir "<runDir>" --skipped "確認を飛ばす指定（--yes）" <--search | --no-search> <--ai | --no-ai>
  ```

- そうでなければ、返った `markdown` を**そのまま**使う人に示し、**ここでターンを終えて返事を待つ**。自分で合意したことにしない
- 返事が合意（「進めて」など）なら、合意を記録して手順 6 へ進む。`--agreed` には、合意の要点（直した点があればそれも）を 1 文で書く

  ```bash
  node "$ROOT/scripts/record-agreement.mjs" --run-dir "<runDir>" --agreed "<合意の要点>" <--search | --no-search> <--ai | --no-ai>
  ```

- 前回を引き継いだ診断で、返事が設定を変えたいというものなら、引き継いだままでは変えない。変えると前回と比べられなくなるため、
  `--baseline` を付けずに新しく診断し直すことを伝えて終える
- 返事が直したい点なら、直して示し直す
  - 前提（利用者・成果・提供物など）に関わる点は、手順 3 の前段を、`brief` に元の `brief` と使う人の言葉を足して起動し直し、
    記録し直す。そのあと手順 4 を `feedback` 付きで行う
  - 擬似訪問者だけに関わる点（人を足す・外す、状況・ゴール・検索しそうな言葉を変える）は、手順 4 の依頼文に
    `previousVisitors: <visitorsPath>` と `feedback: <使う人の言葉>` を足して起動し直し、記録し直す
  - 記録し直したら、もう一度 `show-proposal.mjs` の文面を示して返事を待つ。合意するまで繰り返す

## 手順 6: 検索の段

`--no-search` が指定されていたら、エージェントを起動せず、API も呼ばずに、飛ばしたことを記録して手順 7 へ進む。

```bash
node "$ROOT/scripts/record-search.mjs" --run-dir "<runDir>" --url "<URL>" --skipped "依頼者の指定（--no-search）で検索の段を飛ばした" </dev/null
```

そうでなく、`searchAvailable` が `true`、または `clientData` があるなら、`Agent` で `webmarketing-review-searcher` を起動する。

```
knowledgeDir: <knowledgeDir>
runDir: <runDir>
profilePath: <profilePath>
visitorsPath: <visitorsPath>
siteUrl: <URL>
searchCommand: <searchCommand>
clientData: <ファイルのパスの並び、または「なし」>
baselineSearchPath: <baseline.searchPath。前回を引き継いでいなければ「なし」>
```

前回を引き継いだ診断で、`baseline.searchPerformed` が `false` なら、検索の段を起動せずに `--skipped "前回の診断は検索の段を行っていない"` で記録する。

返却テキストをそのまま記録に渡す。記録は、検索の段の結果から擬似訪問者の入口を書き込む（前回を引き継いだ診断でも、入口はその回の検索結果から選び直す）。

```bash
node "$ROOT/scripts/record-search.mjs" --run-dir "<runDir>" --url "<URL>" <<'RESPONSE'
<返却テキストそのまま>
RESPONSE
```

どちらも無ければ、エージェントを起動せずに、行わなかったことを記録する。利用者には、検索の段を行うには
`searchCredentialsHint` の認証情報か、依頼者のデータが要ることを伝える。

```bash
node "$ROOT/scripts/record-search.mjs" --run-dir "<runDir>" --url "<URL>" --skipped "検索の API の認証情報も、依頼者のデータも無い" </dev/null
```

`recorded` なら、調べた検索語とサイトの見え方、各擬似訪問者の入口（どの検索語の、どの結果から入るか）を利用者に述べる。

## 手順 6b: AI の段

`--no-search` か `--no-ai` が指定されていたら、エージェントを起動せず、API も呼ばずに、飛ばしたことを記録して手順 7 へ進む。

```bash
node "$ROOT/scripts/record-ai.mjs" --run-dir "<runDir>" --url "<URL>" --skipped "依頼者の指定（--no-search / --no-ai）で AI の段を飛ばした" </dev/null
```

`searchAvailable` が `false` なら、同じく `--skipped "AI の回答の API の認証情報が無い"` で記録する。
擬似訪問者のだれも `aiPrompts` を持たなければ、`--skipped "AI に聞きそうな問いを持つ擬似訪問者がいない"` で記録する。

そうでなければ、`Agent` で `webmarketing-review-ai-reader` を起動する。

```
knowledgeDir: <knowledgeDir>
runDir: <runDir>
profilePath: <profilePath>
visitorsPath: <visitorsPath>
siteUrl: <URL>
searchCommand: <searchCommand>
repeats: <repeats>
```

返却テキストをそのまま記録に渡す。記録は、回答に名前が挙がったか・出典にこのサイトがあるかを回答の記録から決め、
AI から来る人（`channel: "ai"`）の入口を、選ばれた回答の出典から書き込む。

```bash
node "$ROOT/scripts/record-ai.mjs" --run-dir "<runDir>" --url "<URL>" <<'RESPONSE'
<返却テキストそのまま>
RESPONSE
```

`recorded` なら、名前を出さない問いで名前が挙がった割合（`mentionedInUnnamed`）、出典にサイトがあった回答の数、壁の数、
AI から来る人の入口を利用者に述べる。

## 手順 7: 擬似訪問者を歩かせる

各擬似訪問者を `repeats` 本ずつ歩かせる（手順 1 の `repeats`）。`recorded` の `visitors` の全員 × `repeats` 本を、
**1 回のメッセージで並列に** `Agent` で `webmarketing-review-walker` として起動する。依頼文には次だけを書く。
ある道のりの結果を、別の道のり（別の訪問者も、同じ訪問者の別の本も）に見せない。何本目かは歩く主体に伝えない。

```
knowledgeDir: <knowledgeDir>
runDir: <runDir>
profilePath: <profilePath>
visitorsPath: <visitorsPath>
searchPath: <searchPath>
visitorId: <id>
visitCommand: <visitCommand>
```

返ってきた順に、返却テキストをそのまま記録に渡す。`--repeat` には、その起動が何本目か（1〜`repeats`）を渡す。

```bash
node "$ROOT/scripts/record-walk.mjs" --run-dir "<runDir>" --visitor "<id>" --repeat <n> <<'RESPONSE'
<返却テキストそのまま>
RESPONSE
```

- エージェントが失敗した、または直しても通らない場合は、失敗として記録し、残る訪問者で続ける

  ```bash
  node "$ROOT/scripts/record-walk.mjs" --run-dir "<runDir>" --visitor "<id>" --repeat <n> --failed "<理由>" </dev/null
  ```

- `recorded` なら、その道のりの結末と壁の数を利用者に述べる

## 記録が通らないとき（手順 3〜7 に共通）

記録のスクリプトが `invalid` を返したら、`errors` を同じエージェントに伝えて直させる（`SendMessage` が使えればそれで続け、
使えなければ前回の返却と `errors` を添えて起動し直す）。2 回直しても通らなければ、手順 3・4 では理由を伝えて終える。
手順 6 では行わなかったこととして `--skipped` で記録して続ける。

## 手順 8: 壁を問題にまとめ、解決案を添える

`<runDir>/search.json`・`<runDir>/ai.json`・`<runDir>/walks/*.json`・`<profilePath>`・`<visitorsPath>` を読み、次を決める。
ここで決めるのは意味の判断だけであり、決まりの確認と重さの順は手順 9 のスクリプトが行う。

レポートは、前段の要点（問題の全体像と、問題ごとの「どういう問題か」と解決案）と、後段の詳細（問題ごとの根拠・
検索語ごとの見え方・訪問者ごとの道のり）に分かれる。**あなたが書くのは要点の中身である。** 詳細は記録からスクリプトが並べる。
読み手はユーザビリティとウェブマーケティングの専門家であり、問題を正しく掴めれば打ち手を自分で組み立てる。
解決案ではなく問題の把握を主にし、要点だけで読み終えられる長さにする。

**問題（`walls`）**
- 検索の段の壁（`search.json` の `barriers`、id は `s-b…`）と、AI の段の壁（`ai.json` の `barriers`、id は `a-b…`・`a-r…`）と、
  道のりの壁（`walks` の `barriers`、id は `v1-r2-b…`。
  同じ訪問者の繰り返しの本ごとに別の壁として記録されている）を、**同じ原因**ごとにまとめる。
  同じ訪問者の別の本で同じ原因の壁が現れたなら、同じ問題に入れる（繰り返しても現れる、ぶれにくい問題である）。
  検索結果や AI の紹介の約束と LP の食い違いのように、検索の段・AI の段と道のりの両方に現れた同じ原因は、同じ問題に入れる。
  別の訪問者が同じ原因の壁にぶつかったなら、同じ問題に入れる。これが、その問題の重さの根拠になる
- **どの壁も、ちょうど 1 つの問題に入れる。** 1 つしか無い壁を、重複が無いことを理由に落とさない
- `title` は、どこで・何が起きるかを 1 行で書く（「サービスの問い合わせフォームが重く、送る直前でためらう」）
- `description` は、どういう問題かを 1〜3 文で書く。どこで（検索結果か、どのページのどの要素か）、何が原因で、
  検索者・訪問者の判断にどう効くか。どの訪問者がどの手順でという経緯は書かない（詳細にスクリプトが並べる）
- `solutions` は 1〜3 個。問題を解く打ち手の方向を 1 文ずつ書く。文言の例や項目の一覧まで書き込まない
  （地点ごとの打ち手は、壁の `recommendation` として詳細に残る）。別の問題と打ち手が重なるときも、その問題に効く部分を書く

**全体像（`overview`）**
- 3〜5 文。問題がどの段階（検索結果・入口のページ・検討の途中・行動の手続き・再訪）に、どんな種類で、どの重さで
  集まっているかを書く。主たる利用者が何と検索し何を期待するかは、問題の位置づけに要る範囲で触れる。
  個々の訪問者の経緯や解決案は書かない

**効いている点（`strengths`）**
- 検索者・訪問者を先へ進めた点のうち、問題を直すときに変えずに残すべきもの

**確かめるべきこと（`verification`）**
- 結果は仮説である。壁の `toVerify` と、主要な問題について、アクセス解析・Search Console・広告の管理画面・
  利用者テストで何を確かめれば裏づけられるかを書く。問題の識別子（`W1`）を添える

## 手順 9: 記録とレポートを書く

```bash
node "$ROOT/scripts/write-report.mjs" --run-dir "<runDir>" --url "<URL>" <<'SYNTHESIS'
{
  "overview": "...",
  "strengths": ["..."],
  "walls": [{ "id": "W1", "title": "...", "description": "...", "solutions": ["..."], "barrierIds": ["s-b1", "v1-b1", "v2-b3"] }],
  "verification": ["..."]
}
SYNTHESIS
```

`invalid` なら `errors` に従って直し、もう一度渡す。`written` なら次へ。

## 手順 10: 報告する

全文を貼らず、次を返す。

- レポートの所在（`reportPath`）
- ファネルの段階ごとの点（`scores`。点・繰り返しの幅・到達）と、前回を引き継いだ診断なら前回との比較
- 問題の全体像と、重い順の上位の問題（3 つまで）とその解決案
- 調べた検索語のうち、主たる利用者の期待とサイトの見え方が食い違っていたもの
- AI の段の結果（名前を出さない問いで名前が挙がった割合、出典にサイトがあった割合、紹介の壁）
- 擬似訪問者ごとの入口と、本ごとの結末を 1 行ずつ
- 検索の段を行わなかった・道のりを得られなかった本（`failedWalks`）があれば、その旨
- 検索の API にかかった費用（`searchApiCostUsd`）
- この結果は仮説であり、確かめるべきことがレポートにあること

## 縮退

- 入口を取得できない・ブラウザが無いときは、記録を作らずに理由を伝えて終える
- 検索の段を行えなくても、仮の入口で擬似訪問者を歩かせて続ける
- 一部の擬似訪問者が失敗しても、残る訪問者で統合する
- どのコマンドも、想定外の失敗は `kind: "not-executed"` と `reason` で返る。その手順の成果は得られていないため、
  得られたものとして先へ進まない