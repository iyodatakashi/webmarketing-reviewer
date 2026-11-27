# webmarketing-reviewer

公開済みのウェブサイト（コーポレートサイト・サービスサイト・LP など）を、ウェブマーケティングの観点で診断し、
問題と解決案を示す Claude Code のスキル。

主たる利用者が何と検索し何を期待するかを検索結果から読み、擬似訪問者（その日のうちに行動する人・検討して後日戻る人）に、
実際に見た検索結果から入ってサイトを辿らせて、検索の段からコンバージョンまでのどこで、なぜ離れるかを見つける。
手法と根拠は [docs/method.md](docs/method.md)。

## 使う

前提: Node.js 22 以上、Google Chrome（または Chromium / Edge）。別の場所にあるブラウザは
環境変数 `WEBMARKETING_REVIEWER_CHROME` に実行ファイルのパスを置く。

```bash
npm run link   # skills/ と agents/ を ~/.claude/skills, ~/.claude/agents へシンボリックリンクする
```

検索の段（検索結果・広告・検索数）には [DataForSEO](https://dataforseo.com) のアカウントが要る（従量課金。1 回の診断で 0.3 USD 程度）。
認証情報はリポジトリの外に置く。無ければ検索の段を飛ばし、来訪の経緯を推定して診断する。

```bash
mkdir -p ~/.config/webmarketing-reviewer
cat > ~/.config/webmarketing-reviewer/dataforseo.json <<'JSON'
{ "login": "<API login>", "password": "<API password>" }
JSON
chmod 600 ~/.config/webmarketing-reviewer/dataforseo.json
```

環境変数 `DATAFORSEO_LOGIN` / `DATAFORSEO_PASSWORD` でもよい。

Claude Code で:

```
/webmarketing-review https://example.co.jp/
/webmarketing-review https://example.co.jp/lp/ 狙いは中小企業の総務、成果は無料体験の申し込み
```

前提と擬似訪問者の案を組み立てたところで、いったん止まって案を示す。合っていれば「進めて」、違えば直したい点を返すと、
直して示し直す。合意してから、検索結果の取得（有料の API）と歩行に進む。`--yes` を付けると確認を飛ばす
（`claude -p` のように対話できない実行で使う）。

`--no-search` を付けると、認証情報があっても検索の段と AI の段の両方を飛ばし、サイトの中のウォークスルーだけを行う（有料の API を呼ばない）。
`--no-ai` は AI の段（ChatGPT・Gemini に聞く段）だけを飛ばす。
検索なしは設定の合意と一緒に記録され、その実行では検索の API のコマンド（`scripts/search.mjs`）が呼ばれても API を呼ばずに断る。

```
/webmarketing-review https://example.co.jp/ --no-search
```

同じサイトを時期を変えて測り直すときは、前回の記録を `--baseline` で渡す。前回の前提・擬似訪問者・検索語を引き継ぎ、
同じ条件で歩かせる。入口は、その回の検索結果（検索なしならその回のサイト）から選び直す（設定の確認は行う。変えたいなら引き継がずに新しく診断する）。

```
/webmarketing-review https://example.co.jp/ --baseline results/example.co.jp/2026-11-25-1 --no-search
```

URL の後ろに、依頼者が知っている前提（狙う顧客・成果など）を書くと、サイトからの推定より優先する。
依頼先から Search Console の検索クエリや、検索広告の検索語句の書き出しをもらえた場合は、そのファイルのパスを並べると、
検索語の仮説より優先して使う。

```
/webmarketing-review https://example.co.jp/ ~/Downloads/queries.csv ~/Downloads/search-terms.csv
```

結果は、起動したディレクトリの `results/<ホスト>/<日付>-<n>/` に置かれる。

| ファイル | 中身 |
|---|---|
| `report.md` | レポート。前段の要点（問題の全体像、問題ごとの中身と解決案）と、後段の詳細（問題ごとの根拠・検索の入口・擬似訪問者の道のり・前提・確かめるべきこと） |
| `diagnosis.json` | レポートの元になる記録 |
| `run.json` | 手法の版と、引き継いだ前回の診断 |
| `robots.json` | robots.txt での AI のクローラーの許可 |
| `ai.json` | AI の段の結果（AI の回答・名前が挙がったか・出典・壁） |
| `profile.json` | サイトの前提 |
| `search.json` / `search/` | 検索の段の結果と、検索の API の返り値・帳簿（費用） |
| `visitors.json` | 擬似訪問者と、その入口 |
| `walks/<訪問者>.json` | 擬似訪問者ごとの道のり |
| `pages/` `screens/` | 取得したページの記録・要約と画面 |

1 回の診断で、擬似訪問者 2〜4 人がそれぞれ十数ページを開く。数分から 20 分ほどかかる。

## License

[MIT](LICENSE)
