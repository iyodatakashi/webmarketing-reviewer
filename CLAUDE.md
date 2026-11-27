# webmarketing-reviewer

公開サイトをウェブマーケティングの観点で診断する Claude Code のスキル。使い方は `README.md`、
診断の手法と根拠は `docs/method.md`。

## 構成

| 場所 | 役割 |
|---|---|
| `skills/webmarketing-review/SKILL.md` | 起動口。手順を進めるオーケストレーター。利用者のスレッドで動き、途中経過を見せる |
| `agents/webmarketing-review-profiler.md` | 前段。サイトの前提（提供物・利用者・コンバージョン・代替手段）を組み立てる |
| `agents/webmarketing-review-searcher.md` | 検索の段。合意した言葉から検索語を広げ、検索結果の API で意図とサイトの見え方を調べ、擬似訪問者の入口を選ぶ |
| `agents/webmarketing-review-caster.md` | 前提から擬似訪問者の案（検索しそうな言葉・AI に聞きそうな問いを含む）を組み立てる。案は使う人と合意してから使う |
| `agents/webmarketing-review-ai-reader.md` | AI の段。合意した問いを ChatGPT・Gemini に繰り返し聞き、回答でのサイトの紹介を読み、AI から来る人の入口を選ぶ |
| `agents/webmarketing-review-walker.md` | 擬似訪問者 1 人としてサイトを歩く。訪問者の数だけ並列に起動される |
| `knowledge/` | エージェントが実行時に読む手順と語彙（`premise.md` / `search.md` / `ai.md` / `visitors.md` / `walkthrough.md` / `barriers.md`） |
| `docs/method.md` | 手法の理由と出典。人が読む |
| `scripts/*.mjs` | CLI。スキルとエージェントから呼ばれる |
| `scripts/lib/*.mjs` | 決定論的な処理の実体 |
| `assets/extract-page.js` | ページの中で評価される抽出の処理。取り出す事実の形の唯一の出所 |
| `schema/*.schema.json` | 前提・道のり・統合の記録の形 |

`skills/` と `agents/` は製品である。開発用のスキルを足すなら `.claude/skills/` に置き、混ぜない。

## 配り方

プラグインにしない。`npm run link` で `~/.claude/skills/` と `~/.claude/agents/` へシンボリックリンクし、
リポジトリで直したものがそのまま効くようにする。エージェントやスキルを足したら、もう一度 `npm run link` する。
スキルはリンクの先を `readlink -f` で辿ってリポジトリの根を求める。

## 決まり

- **手法を変えるときは、先に `docs/method.md` を直す。** 診断の動き（誰がどのページをどう見るか）は、
  ウェブマーケティングとしてどう検証するのが良いかの根拠から決める。根拠の無い仮決めで動きを足さない
- **前提・擬似訪問者の組み立て・検索の段・AI の段・歩行を、別の主体に分ける。** 擬似訪問者を歩く主体に作らせない。
  訪問者どうしは互いの結果を見ない
- **設定は、費用のかかる段（検索結果の API・AI の回答の API・歩行）より前に、使う人とすり合わせる。** 合意（または確認を飛ばしたこと）と、
  検索の段・AI の段を行うかが記録されるまで、`search.mjs` はその段の API を呼ばず、`record-search.mjs` / `record-ai.mjs` はその段を受け付けない
- **決定論であるべき確認を LLM に委ねない。** 記録の形、参照の整合、道のりの決まり、壁の重さの順はスクリプトが確かめる。
  LLM が担うのは意味の判断（訪問者の組み立て、歩行、壁を問題にまとめること、解決案）だけにする
- **外部への通信は `scripts/visit.mjs`（ページと robots.txt）と `scripts/search.mjs`（検索結果と AI の回答の API）だけが行う。**
  エージェントの Bash は、渡されたこれらのコマンドの実行に限る
- **認証情報をリポジトリに入れない。** 検索の API の認証情報は環境変数か `~/.config/webmarketing-reviewer/` に置く。
  呼べる回数の上限と実際にかかった額は `scripts/lib/ledger.mjs` が持つ
- 実行コードは依存パッケージを持たない Node.js ESM。型は JSDoc で付け、`tsc --checkJs` で検査する

## 確かめ方

```bash
npm test          # node --test
npm run typecheck # tsc --checkJs
```

プロンプト（スキル・エージェント・ナレッジ）は非決定的であり、文面の一致では検証しない。
実在のサイトで `/webmarketing-review` を動かし、`report.md` を読んで確かめる。

- **動作確認・試しの実行は、既定で `--no-search` を付ける。** 検索の API と AI の回答の API（どちらも DataForSEO）は従量課金であり、
  スキルを直す過程では使ってほしくない場面がある。`--no-search` は両方を止める。検索・AI の回答ありで動かすのは、
  人がその実行についてそれを明示したときだけ。作業の指示に書かれていなければ使わない
- 止めた段は合意の記録（`visitors.json` の `agreement.searchStage` / `aiStage`）に残り、`scripts/search.mjs` はそれを見て API を呼ばずに断る
