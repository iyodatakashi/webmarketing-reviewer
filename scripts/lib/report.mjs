/**
 * 人が読むレポートの生成。前段の要点（問題の全体像・問題と解決案）と、後段の詳細（問題ごとの根拠・検索の入口・
 * 擬似訪問者の道のり・前提）に分ける。記録（diagnosis.json）の内容を並べ直すだけで、判断を加えない。
 */

const INTENT = /** @type {Record<string, string>} */ ({ 'same-day': '当日型', deliberating: '検討型' });
const AWARENESS = /** @type {Record<string, string>} */ ({
  'problem-aware': '課題に気づいている',
  'solution-aware': '解決の手段を知っている',
  'product-aware': 'この提供物を知り比べている',
  'most-aware': 'この提供物に決めかけている',
});
const DEVICE = /** @type {Record<string, string>} */ ({ desktop: 'デスクトップ', mobile: 'モバイル' });
const FACTOR = /** @type {Record<string, string>} */ ({
  relevance: '関連性',
  clarity: '明瞭さ',
  value: '価値と動機',
  anxiety: '不安',
  effort: '手間',
  prompt: 'きっかけ',
  'missing-answer': '判断の問いへの答えが無い',
  'no-takeaway': '持ち帰りが無い',
  'return-path': '再訪の入口',
  'not-found': '検索結果に出ない',
  'snippet-mismatch': 'タイトル・説明文が期待に応えない',
  'ad-mismatch': '広告文が意図に合わない',
  'weaker-promise': '並ぶ他社より選ぶ理由が弱い',
  'ai-inaccurate': 'AI の紹介が事実と違う・古い',
  'ai-weaker-promise': 'AI の紹介で並ぶ他社より選ぶ理由が弱い',
  'ai-missing-answer': 'AI の回答が判断の問いに答えない',
  'ai-crawler-blocked': 'AI の検索のクローラーを締め出している',
});
const INTENT_TYPE = /** @type {Record<string, string>} */ ({ navigational: '案内型', informational: '情報型', transactional: '取引型' });
const KEYWORD_SOURCE = /** @type {Record<string, string>} */ ({ data: '依頼者のデータ', api: '検索結果を取得', hypothesis: '仮説' });
const ENTRY_RESULT = /** @type {Record<string, string>} */ ({ organic: '自然検索の結果', paid: '広告', none: '検索結果を経ない' });
const EFFECT = /** @type {Record<string, string>} */ ({ 'drop-off': '離脱', 'slow-down': '勢いを削ぐ' });
const RESULT = /** @type {Record<string, string>} */ ({
  'reached-action': '主たる行動に踏み切った',
  'micro-converted': '小さな行動を取った',
  'returning-later': '後日また来るつもりで離れた',
  left: '検討をやめて離れた',
});
const ACTION = /** @type {Record<string, string>} */ ({
  follow: '辿る',
  'micro-conversion': '小さな行動',
  'primary-action': '主たる行動に踏み切る',
  'end-visit': '今日はここまで',
  leave: '離れる',
});
const ANSWERED = /** @type {Record<string, string>} */ ({ yes: '得られた', partly: '一部', no: '得られない' });
const SOURCE = /** @type {Record<string, string>} */ ({ site: 'サイトの記述', brief: '依頼者の指定', inferred: '推定' });
const VERDICT = /** @type {Record<string, string>} */ ({ changed: '変化あり', 'within-noise': 'ぶれの範囲内', 'not-comparable': '比べられない' });
const AI_LABEL = /** @type {Record<string, string>} */ ({ chat_gpt: 'ChatGPT', gemini: 'Gemini' });
const PURPOSE = /** @type {Record<string, string>} */ ({ search: '検索', user: '利用者の求めによる取得', training: '学習' });
const UNIT = /** @type {Record<string, string>} */ ({ F1: '検索語', F2: '出ている検索語', A1: '回答・概要', A2: '回答・概要', A3: '回答', F3: '訪問', F4: '判断の問い', F5: '訪問', F6: '訪問', F7: '訪問' });
const CHECK_LABEL = /** @type {Record<string, string>} */ ({
  relevance: '関連性',
  clarity: '明瞭さ',
  value: '価値',
  anxiety: '不安',
  effort: '手間',
  prompt: 'きっかけ',
});

export const LIMITATIONS = [
  '擬似訪問者は実在の訪問者ではない。結果は、実際の訪問者がどこで離れるかについての仮説であり、アクセス解析（ページごとの離脱、経路）や利用者テストで確かめて使う。',
  '利用者・コンバージョンなどの前提の多くは、サイトの記述からの推定である。推定の印が付いた前提が違えば、それに依拠した壁も成り立たない。',
  '検索結果は時刻・場所・端末・検索者で変わる。取得した検索結果は一時点の見本であり、広告が見えなかったことは出稿していないことを意味しない。検索数は Google 広告由来の推定値である。',
  'ログインの先、フォームの送信後、リンクを持たない画面の中の操作（タブの切り替え・画面の中で開く窓）、検索以外のサイトの外のきっかけ（SNS・メール・ディスプレイ広告）、実際の回線での表示の速さは見ていない。',
];

/**
 * @param {any} diagnosis
 * @returns {string}
 */
export function renderReport(diagnosis) {
  const { profile, pages, search, visitors, agreement, walls, synthesis } = diagnosis;
  const keywordOf = new Map(search.keywords.map((/** @type {any} */ k) => [k.id, k]));
  const walks = diagnosis.walks.filter((/** @type {any} */ w) => !w.failed);
  /** @type {string[]} */
  const lines = [];
  const push = (/** @type {string} */ line = '') => lines.push(line);
  const pageLabel = (/** @type {string} */ id) => {
    const page = pages[id];
    return page ? `[${page.title || page.finalUrl}](${page.finalUrl})` : id;
  };
  const visitorOf = (/** @type {string} */ id) => visitors.find((/** @type {any} */ v) => v.id === id);
  const visitorLabel = (/** @type {string} */ id) => `${id}（${visitorOf(id)?.label ?? '不明'}）`;
  const barriers = new Map([
    ...walks.flatMap((/** @type {any} */ w) => w.barriers.map((/** @type {any} */ b) => [b.id, { ...b, visitorId: w.visitorId, repeat: w.repeat }])),
    ...search.barriers.map((/** @type {any} */ b) => [b.id, b]),
    ...diagnosis.ai.barriers.map((/** @type {any} */ b) => [b.id, b]),
  ]);
  const answerOf = new Map(diagnosis.ai.answers.map((/** @type {any} */ a) => [a.id, a]));
  const wallOfBarrier = new Map(walls.flatMap((/** @type {any} */ w) => w.barrierIds.map((/** @type {string} */ id) => [id, w.id])));
  const wallIdsOf = (/** @type {any[]} */ members) => [...new Set(members.map((b) => wallOfBarrier.get(b.id)))].join(' ');
  const appearance = (/** @type {any} */ wall) =>
    [
      wall.keywordIds.length > 0 ? `検索結果（${wall.keywordIds.length}/${search.keywords.length} 語）` : null,
      wall.promptKeys.length > 0 ? `AI の回答（${wall.promptKeys.length} 問）` : null,
      wall.visitorIds.length > 0 ? `サイトの中（${wall.visitorIds.length}/${visitors.length} 人）` : null,
    ]
      .filter(Boolean)
      .join('・');
  const scoreText = (/** @type {number | null} */ score) => (score === null ? '—' : score.toFixed(1));
  const bandText = (/** @type {any} */ s) => (s.band === null || s.id === 'F1' || s.id === 'F2' || diagnosis.run.repeats === 1 ? '—' : `${s.band.min.toFixed(1)}〜${s.band.max.toFixed(1)}`);
  const reasonText = (/** @type {any} */ s) => s.reasons.map((/** @type {any} */ r) => `${FACTOR[r.factor]} ${r.barrierIds.length}`).join('・') || '—';
  const weight = (/** @type {any} */ wall) => (wall.dropOff ? '離脱' : '勢いを削ぐ');

  push(`# ウェブマーケティング診断: ${diagnosis.host}`);
  push();
  push(`- 診断した URL: ${diagnosis.url}`);
  push(`- 実行: ${diagnosis.executedAt}`);
  push(`- 擬似訪問者: ${visitors.length} 人 / 開いたページ: ${Object.keys(pages).length} ページ`);
  push(`- 手法の版: ${diagnosis.run.methodVersion}`);
  const { baseline } = diagnosis.run;
  if (baseline !== null) {
    push(
      `- 前回の診断: ${baseline.runDir}（前提・擬似訪問者・検索語を引き継いだ。手法の版は${
        baseline.methodVersion === diagnosis.run.methodVersion ? '前回と同じ' : `前回（${baseline.methodVersion}）と違う`
      }）`,
    );
  }
  push(
    agreement.status === 'agreed'
      ? `- 設定: 前提と擬似訪問者は、使う人と合意したもの（${agreement.note}）`
      : `- 設定: 前提と擬似訪問者は、使う人と確かめずに進めたもの（${agreement.note}）`,
  );
  push(
    search.performed
      ? `- 検索の段: 検索語 ${search.keywords.length} 語を調べた（${search.dataSources.join('、')}。検索の API の費用 ${diagnosis.searchApiCostUsd} USD）`
      : `- 検索の段: 行わなかった（${search.skipReason}）。擬似訪問者の来訪の経緯は推定である`,
  );
  push(
    diagnosis.ai.performed
      ? `- AI の段: 問い ${new Set(diagnosis.ai.answers.map((/** @type {any} */ a) => `${a.visitorId}#${a.prompt}`)).size} 件を ${diagnosis.ai.platforms.map((/** @type {string} */ p) => AI_LABEL[p]).join('・')} に ${diagnosis.run.repeats} 回ずつ聞いた（回答 ${diagnosis.ai.answers.length} 件）`
      : `- AI の段: 行わなかった（${diagnosis.ai.skipReason}）`,
  );
  push();
  push('> この診断は、サイトの記述から組み立てた擬似訪問者がサイトを歩いた結果である。実際の訪問者の行動の記録ではない。');
  push('> 結果は仮説として扱い、詳細の「確かめるべきこと」で裏づけてから使う。');
  push();

  push('## 要点');
  push();
  push(synthesis.overview);
  push();
  push('### ファネルの段階ごとの点（10 点満点）');
  push();
  push('| | 問い | 段階 | 点 | 繰り返しの幅 | 単位 | 到達 | 点を下げた理由（壁の数） |');
  push('|---|---|---|---|---|---|---|---|');
  for (const s of diagnosis.scores) {
    push(`| ${s.id} | ${s.question} | ${s.stage} | ${scoreText(s.score)} | ${bandText(s)} | ${UNIT[s.id]} ${s.units} | ${s.reached === null ? '—' : `${s.reached.count}/${s.reached.total}`} | ${reasonText(s)} |`);
  }
  push();
  push(`点は記録された事実から計算している（docs/method.md の 6 節）。繰り返しの幅は、各擬似訪問者を独立に ${diagnosis.run.repeats} 本歩かせたときの、本ごとの点の最小〜最大。`);
  push('到達は、その段階まで進んだ道のりの数（その段階を通る道のりのうち）。理由の内訳は、詳細の「段階ごとの点の内訳」にある。');
  push();
  if (diagnosis.comparison !== null) {
    const { comparison } = diagnosis;
    push('### 前回との比較');
    push();
    push('| | 問い | 前回 | 今回 | 差 | 判定 |');
    push('|---|---|---|---|---|---|');
    for (const c of comparison.stages) {
      push(`| ${c.id} | ${c.question} | ${scoreText(c.previous)} | ${scoreText(c.current)} | ${c.diff === null ? '—' : `${c.diff > 0 ? '+' : ''}${c.diff.toFixed(1)}`} | ${VERDICT[c.verdict]} |`);
    }
    push();
    push('判定は、前回と今回の繰り返しの幅が重なれば「ぶれの範囲内」、重ならなければ「変化あり」。F1・F2 は検索結果を 1 回だけ取るため幅を持たず、差があれば「変化あり」になる。');
    push(`壁の増減: 解消 ${comparison.resolved.length}・新規 ${comparison.added.length}・継続 ${comparison.continued.length}（詳細の「前回からの壁の増減」）`);
    push();
  }
  push('### 問題の一覧');
  push();
  push('| | 問題 | 現れた所 | 重さ |');
  push('|---|---|---|---|');
  for (const wall of walls) push(`| ${wall.id} | ${wall.title} | ${appearance(wall)} | ${weight(wall)} |`);
  push();
  push('重さは、離脱を含むか、現れた擬似訪問者と検索語の数の順で並べている。主たる利用者かどうかでは分けていない。');
  push('各問題の根拠（どこで・誰が・何を見て・なぜ）は、詳細の「問題ごとの根拠」の同じ識別子の項にある。');
  push();
  for (const wall of walls) {
    push(`### ${wall.id}. ${wall.title}`);
    push();
    push(`*${appearance(wall)} / ${weight(wall)}*`);
    push();
    push(wall.description);
    push();
    push('解決案:');
    push();
    for (const solution of wall.solutions) push(`- ${solution}`);
    push();
  }
  if (synthesis.strengths.length > 0) {
    push('### 効いている点');
    push();
    for (const strength of synthesis.strengths) push(`- ${strength}`);
    push();
  }

  push('## 詳細');
  push();
  push('### 段階ごとの点の内訳');
  push();
  for (const s of diagnosis.scores) {
    push(`#### ${s.id}. ${s.question}`);
    push();
    push(`- 点: ${scoreText(s.score)}（${UNIT[s.id]} ${s.units}${s.reached === null ? '' : `、到達 ${s.reached.count}/${s.reached.total}`}${bandText(s) === '—' ? '' : `、繰り返しの幅 ${bandText(s)}`}）`);
    for (const r of s.reasons) {
      push(`- ${FACTOR[r.factor]}: ${r.barrierIds.map((/** @type {string} */ id) => `${id}${wallOfBarrier.has(id) ? ` → ${wallOfBarrier.get(id)}` : ''}`).join(', ')}`);
    }
    push();
  }
  if (diagnosis.comparison !== null) {
    const { comparison } = diagnosis;
    const describe = (/** @type {any} */ item) => {
      const b = item.barriers[0];
      const who = b.keywordId ? `検索「${item.key.split('|')[1]}」` : `${b.visitorId}・${pageLabel(b.pageId)}`;
      return `- ${item.stage} ${who}（${FACTOR[b.factor]}）: ${item.barriers.length} 件`;
    };
    push('### 前回からの壁の増減');
    push();
    push('壁は、段階・擬似訪問者（検索の壁は検索語）・要因・ページの組で、前回と今回を突き合わせている。');
    push();
    for (const [label, items] of /** @type {const} */ ([['解消（前回だけにあった）', comparison.resolved], ['新規（今回だけにある）', comparison.added], ['継続（両方にある）', comparison.continued]])) {
      push(`#### ${label}`);
      push();
      if (items.length === 0) push('なし');
      for (const item of items) push(describe(item));
      push();
    }
  }
  push('### 問題ごとの根拠');
  push();
  for (const wall of walls) {
    push(`#### ${wall.id}. ${wall.title}`);
    push();
    push(`*${appearance(wall)} / ${weight(wall)}*`);
    push();
    for (const id of wall.barrierIds) {
      const b = barriers.get(id);
      if (b.answerIds) {
        const asked = [...new Map(b.answerIds.map((/** @type {string} */ id) => answerOf.get(id)).map((/** @type {any} */ a) => [`${a.visitorId}#${a.prompt}`, a])).values()];
        const platforms = [...new Set(b.answerIds.map((/** @type {string} */ id) => AI_LABEL[answerOf.get(id).platform]))].join('・');
        push(`- **AI の回答（${platforms}）**${asked.map((/** @type {any} */ a) => ` ${a.visitorId} の問い「${a.text}」`).join('、')}（回答 ${b.answerIds.length} 件）: ${FACTOR[b.factor]} / ${EFFECT[b.effect]}`);
        push(`  - 見えたこと: ${b.observation}`);
        push(`  - AI に聞いた人にとって: ${b.why}`);
        push(`  - 回答の記録: ${[...new Set(b.answerIds.map((/** @type {string} */ id) => answerOf.get(id).file))].map((/** @type {string} */ f) => `[${f}](${f})`).join(' ')}`);
      } else if (b.keywordId) {
        const keyword = keywordOf.get(b.keywordId);
        push(`- **検索「${keyword?.keyword}」**（月 ${keyword?.volume ?? '—'}）: ${FACTOR[b.factor]} / ${EFFECT[b.effect]}`);
        push(`  - 見えたこと: ${b.observation}`);
        push(`  - 検索者にとって: ${b.why}`);
        if (keyword?.serpFile) push(`  - 検索結果の記録: [${keyword.serpFile}](${keyword.serpFile})`);
      } else {
        const step = walks.find((/** @type {any} */ w) => w.visitorId === b.visitorId && w.repeat === b.repeat).sessions[b.session - 1].steps[b.step - 1];
        push(`- **${visitorLabel(b.visitorId)}** ${b.repeat} 本目・${b.session} 回目の訪問・手順 ${b.step}（${pageLabel(b.pageId)}）: ${FACTOR[b.factor]} / ${EFFECT[b.effect]}`);
        push(`  - 見えたこと: ${b.observation}`);
        push(`  - 訪問者にとって: ${b.why}`);
        push(`  - その後: ${ACTION[step.action.type]}${step.action.target ? `「${step.action.target}」` : ''} — ${step.action.reason}`);
        if (b.screenshot) push(`  - 画面: [${b.screenshot}](${b.screenshot})`);
      }
      push(`  - この地点の打ち手: ${b.recommendation}`);
      if (b.toVerify) push(`  - 確かめること: ${b.toVerify}`);
    }
    push();
  }

  push('### AI の回答での見え方');
  push();
  if (!diagnosis.ai.performed) {
    push(`AI の段は行わなかった（${diagnosis.ai.skipReason}）。`);
    push();
  } else {
    push('| 訪問者 | 問い | 名前を出したか | AI | 名前が挙がった | 出典にこのサイト | 問題 |');
    push('|---|---|---|---|---|---|---|');
    const groups = new Map();
    for (const a of diagnosis.ai.answers) {
      const key = `${a.visitorId}#${a.prompt}#${a.platform}`;
      groups.set(key, [...(groups.get(key) ?? []), a]);
    }
    for (const group of groups.values()) {
      const [a] = group;
      const problems = wallIdsOf(diagnosis.ai.barriers.filter((/** @type {any} */ b) => group.some((/** @type {any} */ g) => b.answerIds.includes(g.id))));
      push(`| ${a.visitorId} | ${a.text} | ${a.named ? '出した' : '出さない'} | ${AI_LABEL[a.platform]} | ${group.filter((/** @type {any} */ g) => g.mentioned).length}/${group.length} | ${group.filter((/** @type {any} */ g) => g.citedUrls.length > 0).length}/${group.length} | ${problems || '—'} |`);
    }
    push();
    for (const s of diagnosis.ai.strengths) {
      push(`- 効いている点（${s.answerIds.join(', ')}）: ${s.summary}`);
    }
    if (diagnosis.ai.strengths.length > 0) push();
  }
  if (diagnosis.aiOverviews.length > 0) {
    push('Google の AI による概要（検索の段で取った検索結果から）:');
    push();
    push('| 検索語 | 名前を含む語か | 本文に名前 | 出典にこのサイト | 出典の数 |');
    push('|---|---|---|---|---|');
    for (const o of diagnosis.aiOverviews) {
      push(`| ${o.keyword} | ${o.named ? '含む' : '含まない'} | ${o.mentioned ? 'あり' : '無し'} | ${o.siteCited ? 'あり' : '無し'} | ${o.references} |`);
    }
    push();
  }
  if (diagnosis.robots !== null) {
    push(`robots.txt（${diagnosis.robots.url}・${diagnosis.robots.status === 404 ? '無い（すべて許可とみなす）' : `HTTP ${diagnosis.robots.status}`}）での AI のクローラーの扱い:`);
    push();
    push('| クローラー | 運営 | 目的 | このサイトの入口 |');
    push('|---|---|---|---|');
    for (const c of diagnosis.robots.crawlers) push(`| ${c.token} | ${c.owner} | ${PURPOSE[c.purpose]}（${c.note}） | ${c.allowed ? '許可' : '締め出し'} |`);
    push();
    push('学習のためのクローラーを締め出すのはサイトの方針であり、問題として扱っていない。');
    push();
  }

  push('### 検索の入口');
  push();
  if (!search.performed) {
    push(`検索の段は行わなかった（${search.skipReason}）。`);
    push();
  } else {
    push('| 検索語 | 利用者 | 意図 | 検索数（月） | このサイトの見え方 | 問題 | 出所 |');
    push('|---|---|---|---|---|---|---|');
    for (const k of search.keywords) {
      const shown = [
        k.site.organic ? `自然検索 ${k.site.organic.rank ?? '?'} 位` : null,
        k.site.paid ? '広告あり' : null,
      ].filter(Boolean);
      const problems = wallIdsOf(search.barriers.filter((/** @type {any} */ b) => b.keywordId === k.id));
      push(`| ${k.keyword} | ${k.audienceId}・${AWARENESS[k.awareness]} | ${INTENT_TYPE[k.intentType]} | ${k.volume ?? '—'} | ${shown.join('・') || '出ていない'} | ${problems || '—'} | ${KEYWORD_SOURCE[k.source]} |`);
    }
    push();
    for (const k of search.keywords) {
      push(`#### 「${k.keyword}」`);
      push();
      push(`- 検索者が期待すること: ${k.expectation}`);
      push(`- 検索結果から読んだこと: ${k.serpReading}`);
      if (k.site.organic) push(`- このサイトの自然検索の結果: ${k.site.organic.title} — ${k.site.organic.description}（${k.site.organic.url}）`);
      if (k.site.paid) push(`- このサイトの広告: ${k.site.paid.title} — ${k.site.paid.description}（${k.site.paid.url}）`);
      for (const c of k.competitors) push(`- 並ぶ${c.kind === 'paid' ? '広告' : '結果'}（${c.domain}）: ${c.promise}`);
      if (k.serpFile) push(`- 検索結果の記録: [${k.serpFile}](${k.serpFile})`);
      push();
    }
    if (search.strengths.length > 0) {
      push('検索の入口で効いている点:');
      push();
      for (const s of search.strengths) push(`- 「${keywordOf.get(s.keywordId)?.keyword}」: ${s.summary}`);
      push();
    }
  }

  push('### 擬似訪問者の道のり');
  push();
  for (const visitor of visitors) {
    push(`#### ${visitor.id}. ${visitor.label}`);
    push();
    push(`- ${INTENT[visitor.intent]} / ${AWARENESS[visitor.awareness]} / ${DEVICE[visitor.device]}`);
    push(`- どんな人: ${visitor.persona}`);
    push(`- 困りごと: ${visitor.forces.push} / 期待: ${visitor.forces.pull} / 不安: ${visitor.forces.anxiety} / 手放したくないもの: ${visitor.forces.habit}`);
    push(`- 検索しそうな言葉（設定）: ${visitor.searchQueries.map((/** @type {string} */ q) => `「${q}」`).join(' ')}`);
    push(`- 入口: ${visitor.entry.url}（${ENTRY_RESULT[visitor.entry.result]}。${visitor.entry.arrival}）${visitor.entry.approximate ? '※行き先は検索結果の表示の階層からの推定' : ''}`);
    if (visitor.entry.promise) push(`- クリックした結果の約束: ${visitor.entry.promise}`);
    push(`- その日の成功: ${visitor.successCondition}`);
    push();
    for (const walk of diagnosis.walks.filter((/** @type {any} */ w) => w.visitorId === visitor.id)) {
      push(`##### ${walk.repeat} 本目`);
      push();
      if (walk.failed) {
        push(`道のりを得られなかった: ${walk.failed}`);
        push();
        continue;
      }
      for (const session of walk.sessions) {
        push(`###### ${session.session} 回目の訪問 — ${RESULT[session.outcome.result]}`);
        push();
        push(`${session.arrival}。${session.outcome.summary}`);
        push();
        for (const step of session.steps) {
          const issues = Object.entries(step.checks)
            .filter(([, value]) => value === 'fail' || value === 'weak')
            .map(([key, value]) => `${CHECK_LABEL[key]}${value === 'fail' ? '×' : '△'}`);
          const problems = wallIdsOf(
            walk.barriers.filter((/** @type {any} */ b) => b.session === session.session && b.step === step.n),
          );
          push(`${step.n}. ${pageLabel(step.pageId)}${issues.length > 0 ? `（${issues.join(' ')}）` : ''}${problems ? ` → ${problems}` : ''}`);
          push(`   - 「${step.thought}」`);
          push(`   - → ${ACTION[step.action.type]}${step.action.target ? `「${step.action.target}」` : ''}: ${step.action.reason}`);
        }
        push();
        if (session.answers.length > 0) {
          push('| 判断の問い | 答え | 所在 |');
          push('|---|---|---|');
          for (const answer of session.answers) {
            push(`| ${answer.question} | ${ANSWERED[answer.answered]}${answer.note ? `: ${answer.note}` : ''} | ${answer.pageId ? pageLabel(answer.pageId) : '—'} |`);
          }
          push();
        }
        if (visitor.intent === 'deliberating' && session.session === 1) {
          push(`持ち帰れたもの: ${session.takeaway ?? '無し'}`);
          push();
        }
      }
      if (walk.strengths.length > 0) {
        push('この訪問者を先へ進めた点:');
        push();
        for (const s of walk.strengths) push(`- ${pageLabel(s.pageId)}: ${s.summary}`);
        push();
      }
    }
  }

  push('### 診断の前提');
  push();
  push(
    agreement.status === 'agreed'
      ? `次の前提と、上の擬似訪問者の設定は、歩き始める前に使う人に示して合意したものである（${agreement.note}）。`
      : `次の前提と、上の擬似訪問者の設定は、使う人に確かめずに進めたものである（${agreement.note}）。サイトからの推定を含む。`,
  );
  push();
  push(`${profile.siteSummary}`);
  push();
  push(`- サイトの種類: ${profile.siteTypes.join(', ')}`);
  for (const offering of profile.offerings) push(`- 提供物: ${offering.name} — ${offering.description}`);
  for (const audience of profile.audiences) {
    push(`- 利用者 ${audience.id}（${audience.priority === 'primary' ? '主' : '副'}・${SOURCE[audience.source]}）: ${audience.segment} — ${audience.situation}`);
  }
  for (const goal of profile.conversionGoals) {
    push(`- コンバージョン ${goal.id}（${goal.kind}・${SOURCE[goal.source]}）: ${goal.label}${goal.entry ? ` — 入口「${goal.entry.quote}」` : ''}`);
  }
  for (const alternative of profile.alternatives) push(`- 代替手段（${SOURCE[alternative.source]}）: ${alternative.description}`);
  if (profile.unknowns.length > 0) {
    push();
    push('依頼者に確かめたいこと:');
    push();
    for (const unknown of profile.unknowns) push(`- ${unknown}`);
  }
  push();

  push('### 確かめるべきこと');
  push();
  for (const item of synthesis.verification) push(`- ${item}`);
  push();

  push('### この診断の限界');
  push();
  for (const item of LIMITATIONS) push(`- ${item}`);
  for (const note of search.notes) push(`- 検索の段: ${note}`);
  for (const walk of walks) {
    for (const note of walk.notes) push(`- ${walk.visitorId} の ${walk.repeat} 本目: ${note}`);
  }
  push();
  return `${lines.join('\n')}\n`;
}
