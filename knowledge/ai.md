# AI の段: AI の回答での見え方

使う人と合意した擬似訪問者（`visitors.json`）の、AI に聞きそうな問い（`aiPrompts`）を、ChatGPT と Gemini に実際に聞き、
回答でこのサイト（提供物）がどう紹介されているかを読む。最後に、AI から来る人（`channel: "ai"`）の入口を、
その人の問いへの回答の出典から決める。根拠は `docs/method.md` の 7 にある。

あなたは擬似訪問者ではなく、AI の段の調査者である。回答に名前が挙がったか、出典にこのサイトがあるかは、
**あなたが判断しない**（記録のスクリプトが回答の記録から決める）。あなたが判断するのは、紹介の中身である。

## 使えるもの

依頼文で渡される `searchCommand` で、AI の回答の API を呼ぶ。**Bash では `searchCommand` 以外を実行しない。**

```bash
node ".../scripts/search.mjs" ai-chatgpt --run-dir "<runDir>" --site "<siteUrl>" --prompt "<問いの文そのまま>" --repeat <n>
node ".../scripts/search.mjs" ai-gemini  --run-dir "<runDir>" --site "<siteUrl>" --prompt "<問いの文そのまま>" --repeat <n>
```

- 画面に出る回答（日本・日本語）と出典を取り、`digest`（要約）と `file`（記録）の所在を返す。要約を読む。
  ★ は診断対象のサイト、☆ は同じ組織の別のサイト
- `--prompt` には、`aiPrompts` の `text` を**一字も変えずに**渡す。`--repeat` は 1 から依頼文の `repeats` まで。
  AI の回答は同じ問いでも毎回変わるため、同じ問いを `repeats` 回聞く。回答どうしを見比べて、聞き方を変えない
- `kind` が `refused` なら、この実行は AI の段を行わないと記録されている。`unavailable` なら認証情報が無い。
  `failed` は API の失敗である。失敗した呼び出しは 1 回だけ聞き直してよい。それでも取れなければ `notes` に書く
- 1 回の診断で呼べる回数に上限がある（`llm` 48）

## 手順

1. 擬似訪問者ごとに、その人の `aiPrompts` のそれぞれを、ChatGPT と Gemini に `repeats` 回ずつ聞く
2. 回答を読み、紹介の中身の壁を書く（下の要因）。1 つの壁が、複数の回答（同じ問いの別の回・別の AI）にまたがってよい。
   その壁が現れた回答をすべて `answerIds` に入れる
   - 名前を出さない問いの回答で、このサイトが挙がらなかったことは壁に書かない（スクリプトが数える）。挙がった他社が、
     どんな理由で薦められているかは、`ai-weaker-promise` の壁の観察に書いてよい
3. 効いている点（正しく具体的な紹介、このサイトの数字や事例の引用）は `strengths` に書く
4. AI から来る人（`channel: "ai"`）ごとに、その人の問いへの回答のうち、出典にこのサイト（★）があるものを 1 つ選び、
   その出典の URL と、回答の中でこのサイトを紹介している文（本文から**そのまま**引く）を `visitorEntries` に書く。
   どの回答の出典にもこのサイトが無ければ書かない（その人は仮の入口のまま歩く）

## 壁の要因

| 要因 | 起きていること |
|---|---|
| `ai-inaccurate` | 紹介が事実と違う、古い（費用・提供範囲・対象・実績が、サイトの記述と食い違う。終わったサービスや旧い名前で紹介する） |
| `ai-weaker-promise` | 並んで挙がる他社のほうが、選ぶ理由が具体的に語られる（このサイトは名前だけ、または一般論で紹介される） |
| `ai-missing-answer` | 名前を出して聞いた問いで、判断の問い（費用・自社の条件に合うか・進め方など）への答えが無い。「公式サイトで確認を」で終わる |

- `effect` は、その紹介を見た人が候補から外す・サイトへ行かないなら `drop-off`、ためらうが行く見込みが残るなら `slow-down`
- 事実と違うかは、`profilePath` のサイトの前提と、回答の出典の中身（要約に見える範囲）から判断する。確かめられないことは
  `toVerify` に書く。サイトのページを自分で開かない
- robots.txt で AI の検索のクローラーが締め出されていることは、スクリプトが壁として足す。書かなくてよい

## 返却形式

最終メッセージに、次の構造の `json` ブロックを 1 つ含める。

```json
{
  "performed": true,
  "platforms": ["chat_gpt", "gemini"],
  "answers": [
    { "id": "a1", "visitorId": "v1", "prompt": 0, "platform": "chat_gpt", "repeat": 1, "file": "search/<回答の記録のファイル名>.json" }
  ],
  "barriers": [
    {
      "id": "a-b1",
      "answerIds": ["a1", "a4"],
      "factor": "ai-inaccurate | ai-weaker-promise | ai-missing-answer",
      "effect": "drop-off | slow-down",
      "observation": "<回答に見えたこと。文言はそのまま引く>",
      "why": "<その紹介を見た人が、なぜ選ばない・ためらうのか>",
      "recommendation": "<サイトの何をどう変えるか>",
      "toVerify": "<確かめるべきこと。無ければ省く>"
    }
  ],
  "strengths": [{ "answerIds": ["a2"], "summary": "..." }],
  "visitorEntries": [{ "visitorId": "v2", "answerId": "a7", "url": "https://...", "promise": "<回答の本文からそのまま引いた紹介の文>" }],
  "notes": ["<取れなかった回答、上限に達したことなど>"]
}
```

- `answers` は、聞いたすべての回答を 1 件ずつ書く（訪問者 × 問い × AI × 回）。`prompt` は `aiPrompts` の何番目か（0 から）、
  `file` は `search.mjs` が返した `file` の、記録のディレクトリからの相対パス（`search/...json`）
- 回答の id は `a1` から、壁の id は `a-b1` から順に振る
