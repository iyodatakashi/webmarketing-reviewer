/**
 * ファネルの段階ごとの点（10 点満点）。記録された事実（検索の見え方、AI の回答の言及と出典、歩行の手順の問いへの答え、壁、
 * 判断の問いへの答え、持ち帰り）だけから決まり、判断を加えない。定義と根拠は docs/method.md の 6 節と 7 節。
 */

export const STAGES = /** @type {const} */ ([
  { id: 'F1', question: '検索で見つけられるか', stage: '表示' },
  { id: 'F2', question: '検索結果で、クリックしたくなる約束をしているか', stage: 'クリック' },
  { id: 'A1', question: 'AI に聞いたとき、名前が挙がるか', stage: 'AI の回答での表示' },
  { id: 'A2', question: 'AI の回答から、このサイトへ辿れるか', stage: 'AI の回答からのクリック' },
  { id: 'A3', question: 'AI の紹介が、正しく、来たくなる内容か', stage: 'AI の回答の約束' },
  { id: 'F3', question: 'LP で、探しに来たものがここにあると分かるか', stage: '着地' },
  { id: 'F4', question: '検討に必要な情報を十分に得られるか', stage: '検討' },
  { id: 'F5', question: '行動の手続きに、ためらわずに進めるか', stage: '行動' },
  { id: 'F6', question: '後日のために持ち帰れるか', stage: '持ち帰り' },
  { id: 'F7', question: '後日戻ってきて、続きから進めるか', stage: '再訪' },
]);

/** 訪問者の意図ごとの、ファネルの段階の並び */
const PATH = /** @type {Record<string, string[]>} */ ({
  'same-day': ['F3', 'F4', 'F5'],
  deliberating: ['F3', 'F4', 'F6', 'F7', 'F5'],
});
const CHECK_VALUE = /** @type {Record<string, number>} */ ({ ok: 1, weak: 0.5, fail: 0 });
const ANSWER_VALUE = /** @type {Record<string, number>} */ ({ yes: 1, partly: 0.5, no: 0 });
/** 要因そのものが段階を決める壁 */
const STAGE_OF_FACTOR = /** @type {Record<string, string>} */ ({ 'missing-answer': 'F4', 'no-takeaway': 'F6', 'return-path': 'F7' });
const SEARCH_CLICK_FACTORS = ['snippet-mismatch', 'ad-mismatch', 'weaker-promise'];

/**
 * 手順の段階。行動の手順は、最初のページでそのまま行動しても行動に入れる。2 回目の訪問の、行動の前の手順は再訪に入れる。
 * @param {any} session
 * @param {any} step
 * @returns {string}
 */
export function stageOfStep(session, step) {
  if (step.action.type === 'primary-action') return 'F5';
  if (step.action.type === 'micro-conversion') return 'F6';
  if (session.session === 2) return 'F7';
  return step.n === 1 ? 'F3' : 'F4';
}

/**
 * 壁の段階。検索の段の壁は F1（検索結果に出ない）か F2（約束）。
 * @param {any} barrier
 * @param {any} walk 道のりの壁なら、その道のり
 * @returns {string}
 */
export function stageOfBarrier(barrier, walk) {
  if (barrier.answerIds !== undefined) return barrier.factor === 'ai-crawler-blocked' ? 'A2' : 'A3';
  if (barrier.keywordId !== undefined) return SEARCH_CLICK_FACTORS.includes(barrier.factor) ? 'F2' : 'F1';
  if (STAGE_OF_FACTOR[barrier.factor]) return STAGE_OF_FACTOR[barrier.factor];
  const session = walk.sessions[barrier.session - 1];
  return stageOfStep(session, session.steps[barrier.step - 1]);
}

/**
 * 手順の問い（関連性・明瞭さ…）への答えの平均。すべて n/a なら null。
 * @param {any} step
 * @returns {number | null}
 */
function stepValue(step) {
  const values = Object.values(step.checks)
    .filter((value) => value !== 'n/a')
    .map((value) => CHECK_VALUE[String(value)]);
  return values.length === 0 ? null : mean(values);
}

/** @param {number[]} values */
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
/** @param {number[]} units */
const toScore = (units) => (units.length === 0 ? null : Math.round(mean(units) * 100) / 10);

/**
 * その訪問のその段階の壁で、単位の値に上限を付ける。離脱なら 0。手順の問いに現れない要因の勢いを削ぐ壁は 0.5 まで
 * （手順の問いに現れる要因の壁は、手順の問いの weak / fail として値に入っている）。
 * @param {number} value
 * @param {any[]} barriers
 */
function capped(value, barriers) {
  if (barriers.some((b) => b.effect === 'drop-off')) return 0;
  if (barriers.some((b) => STAGE_OF_FACTOR[b.factor])) return Math.min(value, 0.5);
  return value;
}

/**
 * 1 本の道のりの、段階ごとの単位の値。
 * @param {any} walk
 * @param {any} visitor
 * @returns {Record<string, number[]>}
 */
function walkUnits(walk, visitor) {
  /** @type {Record<string, number[]>} */
  const units = { F3: [], F4: [], F5: [], F6: [], F7: [] };
  for (const session of walk.sessions) {
    const barriersOf = (/** @type {string} */ stage) =>
      walk.barriers.filter((/** @type {any} */ b) => b.session === session.session && stageOfBarrier(b, walk) === stage);
    for (const stage of ['F3', 'F5', 'F7']) {
      const values = session.steps
        .filter((/** @type {any} */ step) => stageOfStep(session, step) === stage)
        .map(stepValue)
        .filter((/** @type {number | null} */ v) => v !== null);
      if (values.length > 0) units[stage].push(capped(mean(values), barriersOf(stage)));
    }
    for (const answer of session.answers) units.F4.push(ANSWER_VALUE[answer.answered]);
    if (visitor.intent === 'deliberating' && session.session === 1 && session.outcome.result !== 'left') {
      const micro = session.steps
        .filter((/** @type {any} */ step) => stageOfStep(session, step) === 'F6')
        .map(stepValue)
        .filter((/** @type {number | null} */ v) => v !== null);
      const value = session.takeaway === null ? 0 : micro.length > 0 ? mean(micro) : 1;
      units.F6.push(capped(value, barriersOf('F6')));
    }
  }
  return units;
}

/**
 * 1 本の道のりが、ファネルのどこまで進んだか（その訪問者の段階の並びでの位置）。
 * @param {any} walk
 * @param {any} visitor
 * @returns {number}
 */
function furthest(walk, visitor) {
  const path = PATH[visitor.intent];
  const [first, second] = walk.sessions;
  const lastStage = (/** @type {any} */ session) => stageOfStep(session, session.steps.at(-1));
  if (visitor.intent === 'same-day' || first.outcome.result === 'left') return path.indexOf(lastStage(first) === 'F6' ? 'F4' : lastStage(first));
  if (!second) return path.indexOf('F6');
  return path.indexOf(second.outcome.result === 'reached-action' ? 'F5' : 'F7');
}

/**
 * AI の段の単位。A1 は名前を出さない問いの回答と、名前を含まない検索語の AI による概要。A2・A3 は、名前が挙がった
 * （または名前を出して聞いた）回答。AI による概要は 1 回だけ取るため、繰り返しのどの回にも同じものとして入れる。
 * @param {any} ai ai.json（enrichAi を通ったもの）
 * @param {readonly any[]} aiOverviews 検索語ごとの AI による概要の事実
 * @param {number | null} repeat 繰り返しの何回目か（null ならすべて）
 */
function aiUnits(ai, aiOverviews, repeat) {
  const answers = ai.answers.filter((/** @type {any} */ a) => repeat === null || a.repeat === repeat);
  const talked = answers.filter((/** @type {any} */ a) => a.named || a.mentioned);
  const promised = (/** @type {any} */ answer) => {
    const effects = ai.barriers
      .filter((/** @type {any} */ b) => b.factor !== 'ai-crawler-blocked' && b.answerIds.includes(answer.id))
      .map((/** @type {any} */ b) => b.effect);
    return effects.includes('drop-off') ? 0 : effects.length > 0 ? 0.5 : 1;
  };
  const overviews = aiOverviews.filter((o) => !o.named);
  return {
    A1: [...answers.filter((/** @type {any} */ a) => !a.named).map((/** @type {any} */ a) => (a.mentioned ? 1 : 0)), ...overviews.map((o) => (o.mentioned ? 1 : 0))],
    A2: [
      ...talked.map((/** @type {any} */ a) => (a.citedUrls.length > 0 ? 1 : 0)),
      ...aiOverviews.filter((o) => o.named || o.mentioned).map((o) => (o.siteCited ? 1 : 0)),
    ],
    A3: talked.map(promised),
  };
}

/**
 * @param {{ search: any, ai: any, aiOverviews: readonly any[], visitors: readonly any[], walks: readonly any[], repeats: number }} input
 *   walks は失敗した道のりを除いたもの。各道のりは visitorId と repeat を持つ
 */
export function scoreStages({ search, ai, aiOverviews, visitors, walks, repeats }) {
  const visitorOf = (/** @type {string} */ id) => visitors.find((v) => v.id === id);
  const shown = search.keywords.filter((/** @type {any} */ k) => k.site.organic !== null || k.site.paid !== null);
  const searchUnits = {
    F1: search.keywords.map((/** @type {any} */ k) => (shown.includes(k) ? 1 : 0)),
    F2: shown.map((/** @type {any} */ k) => {
      const effects = search.barriers
        .filter((/** @type {any} */ b) => b.keywordId === k.id && SEARCH_CLICK_FACTORS.includes(b.factor))
        .map((/** @type {any} */ b) => b.effect);
      return effects.includes('drop-off') ? 0 : effects.length > 0 ? 0.5 : 1;
    }),
  };
  const perWalk = walks.map((walk) => {
    const visitor = visitorOf(walk.visitorId);
    return { walk, visitor, units: walkUnits(walk, visitor), furthest: furthest(walk, visitor) };
  });
  const barriers = [
    ...search.barriers.map((/** @type {any} */ b) => ({ ...b, stage: stageOfBarrier(b, null) })),
    ...ai.barriers.map((/** @type {any} */ b) => ({ ...b, stage: stageOfBarrier(b, null) })),
    ...walks.flatMap((walk) => walk.barriers.map((/** @type {any} */ b) => ({ ...b, visitorId: walk.visitorId, stage: stageOfBarrier(b, walk) }))),
  ];

  return STAGES.map(({ id, question, stage }) => {
    const inStage = barriers.filter((b) => b.stage === id);
    const reasons = [...new Set(inStage.map((b) => b.factor))].map((factor) => ({
      factor,
      barrierIds: inStage.filter((b) => b.factor === factor).map((b) => b.id),
    }));
    if (id === 'F1' || id === 'F2') {
      const units = searchUnits[id];
      const score = search.performed ? toScore(units) : null;
      return { id, question, stage, score, band: score === null ? null : { min: score, max: score }, units: units.length, reached: null, reasons };
    }
    if (id === 'A1' || id === 'A2' || id === 'A3') {
      const units = aiUnits(ai, aiOverviews, null)[id];
      const byRepeat = ai.performed
        ? Array.from({ length: repeats }, (_, i) => toScore(aiUnits(ai, aiOverviews, i + 1)[id])).filter((s) => s !== null)
        : [];
      const score = toScore(units);
      const band = byRepeat.length > 0 ? { min: Math.min(...byRepeat), max: Math.max(...byRepeat) } : score === null ? null : { min: score, max: score };
      return { id, question, stage, score, band, units: units.length, reached: null, reasons };
    }
    const all = perWalk.flatMap((w) => w.units[id]);
    const byRepeat = Array.from({ length: repeats }, (_, i) => toScore(perWalk.filter((w) => w.walk.repeat === i + 1).flatMap((w) => w.units[id])))
      .filter((s) => s !== null);
    const onPath = perWalk.filter((w) => PATH[w.visitor.intent].includes(id));
    const reached = onPath.filter((w) => w.furthest >= PATH[w.visitor.intent].indexOf(id)).length;
    return {
      id,
      question,
      stage,
      score: toScore(all),
      band: byRepeat.length === 0 ? null : { min: Math.min(...byRepeat), max: Math.max(...byRepeat) },
      units: all.length,
      reached: { count: reached, total: onPath.length },
      reasons,
    };
  });
}

/**
 * 前回と今回の段階ごとの点の比較と、壁の増減（解消・新規・継続）。壁は、訪問者（検索の壁は検索語）・段階・要因・ページの組で突き合わせる。
 * @param {{ previous: any, current: any }} diagnoses diagnosis.json の中身
 */
export function compareDiagnoses({ previous, current }) {
  const stages = current.scores.map((/** @type {any} */ now) => {
    const before = previous.scores.find((/** @type {any} */ s) => s.id === now.id);
    const comparable = now.score !== null && before.score !== null;
    const overlaps = comparable && now.band.min <= before.band.max && before.band.min <= now.band.max;
    return {
      id: now.id,
      question: now.question,
      previous: before.score,
      current: now.score,
      diff: comparable ? Math.round((now.score - before.score) * 10) / 10 : null,
      verdict: !comparable ? 'not-comparable' : overlaps ? 'within-noise' : 'changed',
    };
  });
  const keyed = (/** @type {any} */ diagnosis) => {
    const keywordOf = new Map(diagnosis.search.keywords.map((/** @type {any} */ k) => [k.id, k.keyword]));
    const walks = diagnosis.walks.filter((/** @type {any} */ w) => !w.failed);
    /** @type {Map<string, any[]>} */
    const map = new Map();
    const add = (/** @type {string} */ key, /** @type {any} */ barrier) => map.set(key, [...(map.get(key) ?? []), barrier]);
    for (const b of diagnosis.search.barriers) add(`${stageOfBarrier(b, null)}|${keywordOf.get(b.keywordId)}|${b.factor}`, b);
    const answerOf = new Map(diagnosis.ai.answers.map((/** @type {any} */ a) => [a.id, a]));
    for (const b of diagnosis.ai.barriers) {
      for (const id of b.answerIds) {
        const a = answerOf.get(id);
        add(`${stageOfBarrier(b, null)}|${a.visitorId}#${a.prompt}|${a.platform}|${b.factor}`, { ...b, answer: a });
      }
    }
    for (const walk of walks) {
      for (const b of walk.barriers) add(`${stageOfBarrier(b, walk)}|${walk.visitorId}|${b.factor}|${b.pageId}`, { ...b, visitorId: walk.visitorId });
    }
    return map;
  };
  const before = keyed(previous);
  const now = keyed(current);
  const pick = (/** @type {Map<string, any[]>} */ from, /** @type {(key: string) => boolean} */ keep) =>
    [...from.entries()].filter(([key]) => keep(key)).map(([key, members]) => ({ key, stage: key.split('|')[0], barriers: members }));
  return {
    stages,
    resolved: pick(before, (key) => !now.has(key)),
    added: pick(now, (key) => !before.has(key)),
    continued: pick(now, (key) => before.has(key)),
  };
}
