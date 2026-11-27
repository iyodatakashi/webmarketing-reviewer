import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  assignEntries,
  collectBarriers,
  rankWalls,
  stageRefusal,
  validateProfile,
  validateSearch,
  validateSynthesis,
  validateVisitors,
  validateWalk,
} from '../scripts/lib/records.mjs';
import {
  PRICING,
  SITE_URL,
  TOP,
  makeAi,
  makeDeliberatingWalk,
  makeDraftVisitors,
  makeProfile,
  makeRunDir,
  makeSameDayWalk,
  makeSearch,
  makeVisitors,
} from './fixtures.mjs';

const pageIds = [TOP, PRICING];
const visitors = () => makeVisitors().visitors;

test('前提: 正しい形は通る', () => {
  assert.deepEqual(validateProfile(makeProfile(), { pageIds, siteUrl: SITE_URL }), []);
});

test('前提: 取得していないページを根拠にできない', () => {
  const profile = makeProfile();
  profile.offerings[0].evidence[0].pageId = 'unknown-000000';
  assert.ok(validateProfile(profile, { pageIds, siteUrl: SITE_URL }).some((e) => e.includes('取得していない')));
});

test('検索の段: 正しい形は通り、行わなかった場合は理由だけを持つ', () => {
  const runDir = makeRunDir();
  assert.deepEqual(validateSearch(makeSearch(), { profile: makeProfile(), visitors: visitors(), runDir, baselineSearch: null }), []);
  const skipped = { performed: false, skipReason: '認証情報が無い', dataSources: [], keywords: [], barriers: [], strengths: [], visitorEntries: [], notes: [] };
  assert.deepEqual(validateSearch(skipped, { profile: makeProfile(), visitors: visitors(), runDir, baselineSearch: null }), []);
});

test('検索の段: 見え方と食い違う壁の要因を置けない', () => {
  const search = makeSearch();
  search.barriers[0].keywordId = 'k1';
  const errors = validateSearch(search, { profile: makeProfile(), visitors: visitors(), runDir: makeRunDir(), baselineSearch: null });
  assert.ok(errors.some((e) => e.includes('not-found')));
});

test('検索の段: 指名の検索を少なくとも 1 つ調べる', () => {
  const search = makeSearch();
  search.keywords[0].intentType = 'transactional';
  const errors = validateSearch(search, { profile: makeProfile(), visitors: visitors(), runDir: makeRunDir(), baselineSearch: null });
  assert.ok(errors.some((e) => e.includes('navigational')));
});

test('擬似訪問者: 正しい形は通る（www の有無は同じサイトとみなす）', () => {
  assert.deepEqual(validateVisitors(makeVisitors(), { profile: makeProfile(), search: makeSearch(), ai: null, siteUrl: SITE_URL }), []);
});

test('擬似訪問者: 主たる利用者に当日型と検討型の両方が要る', () => {
  const document = makeVisitors();
  document.visitors[1].intent = 'same-day';
  document.visitors[1].questions = [];
  const errors = validateVisitors(document, { profile: makeProfile(), search: makeSearch(), ai: null, siteUrl: SITE_URL });
  assert.ok(errors.some((e) => e.includes('deliberating')));
});

test('擬似訪問者: 検索結果から入る入口は、その結果の行き先と文言を持つ', () => {
  const document = makeVisitors();
  document.visitors[0].entry.url = `${SITE_URL}other`;
  document.visitors[0].entry.promise = null;
  const errors = validateVisitors(document, { profile: makeProfile(), search: makeSearch(), ai: null, siteUrl: SITE_URL });
  assert.ok(errors.some((e) => e.includes('行き先')));
  assert.ok(errors.some((e) => e.includes('promise')));

  const paid = makeVisitors();
  paid.visitors[0].entry.result = 'paid';
  assert.ok(validateVisitors(paid, { profile: makeProfile(), search: makeSearch(), ai: null, siteUrl: SITE_URL }).some((e) => e.includes('広告は無い')));
});

test('擬似訪問者: 入口はサイトの外に置けない', () => {
  const document = makeVisitors();
  document.visitors[1].entry.url = 'https://other.example.com/';
  const errors = validateVisitors(document, { profile: makeProfile(), search: makeSearch(), ai: null, siteUrl: SITE_URL });
  assert.ok(errors.some((e) => e.includes('サイトの外')));
});

test('道のり: 当日型と検討型の正しい形は通る', () => {
  const runDir = makeRunDir();
  assert.deepEqual(validateWalk(makeSameDayWalk(), { visitors: visitors(), pageIds, runDir, visitorId: 'v1' }), []);
  assert.deepEqual(validateWalk(makeDeliberatingWalk(), { visitors: visitors(), pageIds, runDir, visitorId: 'v2' }), []);
});

test('道のり: 辿った URL と次に開いたページが食い違えば通らない', () => {
  const walk = makeSameDayWalk();
  walk.sessions[0].steps[0].action.url = `${SITE_URL}other`;
  const errors = validateWalk(walk, { visitors: visitors(), pageIds, runDir: makeRunDir(), visitorId: 'v1' });
  assert.ok(errors.some((e) => e.includes('一致しない')));
});

test('道のり: 離れた手順には離脱の壁が要る', () => {
  const walk = makeSameDayWalk();
  walk.barriers[0].effect = 'slow-down';
  const errors = validateWalk(walk, { visitors: visitors(), pageIds, runDir: makeRunDir(), visitorId: 'v1' });
  assert.ok(errors.some((e) => e.includes('drop-off')));
});

test('道のり: 検討型は 1 回目で離れなければ 2 回歩き、判断の問いに全て答える', () => {
  const walk = makeDeliberatingWalk();
  walk.sessions = [walk.sessions[0]];
  walk.sessions[0].answers = [];
  const errors = validateWalk(walk, { visitors: visitors(), pageIds, runDir: makeRunDir(), visitorId: 'v2' });
  assert.ok(errors.some((e) => e.includes('訪問の回数')));
  assert.ok(errors.some((e) => e.includes('いくらかかるか')));
});

test('道のり: 最後の動きと結末が対応しなければ通らない', () => {
  const walk = makeSameDayWalk();
  walk.sessions[0].outcome.result = 'reached-action';
  const errors = validateWalk(walk, { visitors: visitors(), pageIds, runDir: makeRunDir(), visitorId: 'v1' });
  assert.ok(errors.some((e) => e.includes('対応しない')));
});

test('道のり: 無い画面を指せない', () => {
  const walk = makeDeliberatingWalk();
  walk.barriers[0].screenshot = 'screens/missing.jpg';
  const errors = validateWalk(walk, { visitors: visitors(), pageIds, runDir: makeRunDir(), visitorId: 'v2' });
  assert.ok(errors.some((e) => e.includes('missing.jpg')));
});

const synthesis = () => ({
  overview: '全体像',
  strengths: [],
  walls: [
    { id: 'W1', title: '費用が読めない', description: '料金の情報が無い', solutions: ['費用の目安を示す'], barrierIds: ['v2-b1'] },
    { id: 'W2', title: '料金で離れる', description: '初期費用', solutions: ['初期費用を料金表に入れる'], barrierIds: ['v1-b1'] },
    { id: 'W3', title: '比較の検索に出ない', description: '比較記事に負ける', solutions: ['比較の受け皿を作る'], barrierIds: ['s-b1'] },
  ],
  verification: ['料金ページの離脱を確かめる'],
});

const allBarriers = () =>
  collectBarriers({ walks: [makeSameDayWalk(), makeDeliberatingWalk()], search: makeSearch(), ai: { ...makeAi(), barriers: [] } });

test('統合: 道のりと検索の段のどの壁も、ちょうど 1 つの問題に入り、どの問題も 1〜3 個の解決案を持つ', () => {
  const barriers = allBarriers();
  assert.deepEqual(validateSynthesis(synthesis(), { barriers }), []);

  const dropped = synthesis();
  dropped.walls = dropped.walls.filter((w) => w.id !== 'W3');
  assert.ok(validateSynthesis(dropped, { barriers }).some((e) => e.includes('s-b1')));

  const unsolved = synthesis();
  unsolved.walls[1].solutions = [];
  assert.ok(validateSynthesis(unsolved, { barriers }).some((e) => e.includes('solutions')));
  unsolved.walls[1].solutions = ['a', 'b', 'c', 'd'];
  assert.ok(validateSynthesis(unsolved, { barriers }).some((e) => e.includes('3 件まで')));
});

test('統合: 離脱を含む問題が先に来る（検索の段の離脱も含む）。主たる利用者かどうかでは分けない', () => {
  const ranked = rankWalls(synthesis(), { barriers: allBarriers() });
  assert.deepEqual(ranked.map((/** @type {any} */ w) => w.id), ['W2', 'W3', 'W1']);
  assert.deepEqual(ranked[1].keywordIds, ['k2']);
});

test('擬似訪問者: 主たる利用者は主たる成果を、副の利用者は secondary の成果も目指せる', () => {
  const profile = makeProfile();
  profile.audiences.push({ id: 'a2', priority: 'secondary', segment: '個人', situation: '副業', source: 'inferred', evidence: [] });
  profile.conversionGoals.push({ id: 'g3', kind: 'secondary', label: '個人向けの登録', entry: null, source: 'inferred' });
  const document = makeVisitors();
  document.visitors.push({ ...document.visitors[0], id: 'v3', audienceId: 'a2', goalId: 'g3' });
  assert.deepEqual(validateVisitors(document, { profile, search: makeSearch(), ai: null, siteUrl: SITE_URL }), []);

  document.visitors[0].goalId = 'g3';
  assert.ok(validateVisitors(document, { profile, search: makeSearch(), ai: null, siteUrl: SITE_URL }).some((e) => e.includes('主たる利用者の擬似訪問者')));
  document.visitors[0].goalId = 'g1';
  document.visitors[2].goalId = 'g2';
  assert.ok(validateVisitors(document, { profile, search: makeSearch(), ai: null, siteUrl: SITE_URL }).some((e) => e.includes('primary か secondary')));
});

test('検索の段: 擬似訪問者の全員の入口を、サイトが出ている結果から選ぶ', () => {
  const missing = makeSearch();
  missing.visitorEntries = missing.visitorEntries.slice(0, 1);
  assert.ok(validateSearch(missing, { profile: makeProfile(), visitors: visitors(), runDir: makeRunDir(), baselineSearch: null }).some((e) => e.includes('v2 の入口が無い')));

  const wrong = makeSearch();
  wrong.visitorEntries[1].result = 'organic';
  assert.ok(validateSearch(wrong, { profile: makeProfile(), visitors: visitors(), runDir: makeRunDir(), baselineSearch: null }).some((e) => e.includes('自然検索の結果は無い')));
});

test('案の擬似訪問者は仮の入口だけを持ち、検索の段の選択から入口が書き込まれる', () => {
  const draft = makeDraftVisitors();
  assert.deepEqual(validateVisitors(draft, { profile: makeProfile(), search: null, ai: null, siteUrl: SITE_URL }), []);

  const entered = { ...draft, visitors: assignEntries(draft.visitors, makeSearch()) };
  assert.deepEqual(validateVisitors(entered, { profile: makeProfile(), search: makeSearch(), ai: null, siteUrl: SITE_URL }), []);
  assert.equal(entered.visitors[0].entry.keyword, '勤怠クラウド 料金');
  assert.equal(entered.visitors[0].entry.promise, '勤怠クラウドの料金 — 月額 300 円から');
  assert.match(entered.visitors[0].entry.arrival, /自然検索の 1 位/);
  assert.equal(entered.visitors[1].entry.result, 'none');
});

test('擬似訪問者: 検索しそうな言葉は 1〜3 個', () => {
  const draft = makeDraftVisitors();
  draft.visitors[0].searchQueries = ['a', 'b', 'c', 'd'];
  assert.ok(validateVisitors(draft, { profile: makeProfile(), search: null, ai: null, siteUrl: SITE_URL }).some((e) => e.includes('3 個まで')));
});

test('検索の段: 合意が無い実行と、検索なしと記録した実行では行えない', () => {
  assert.equal(stageRefusal(makeVisitors(), 'search'), null);
  assert.match(String(stageRefusal(makeDraftVisitors(), 'search')), /合意が記録されていない/);
  const off = makeVisitors();
  off.agreement.searchStage = false;
  assert.match(String(stageRefusal(off, 'search')), /--no-search/);
});

test('検索の段: 前回を引き継いだ診断は、前回と同じ検索語を取り直し、入口は選び直す', () => {
  const context = { profile: makeProfile(), visitors: visitors(), runDir: makeRunDir(), baselineSearch: makeSearch() };
  assert.deepEqual(validateSearch(makeSearch(), context), []);
  assert.ok(validateSearch({ ...makeSearch(), visitorEntries: [] }, context).some((e) => e.includes('入口が無い')));
  const fewer = { ...makeSearch(), keywords: makeSearch().keywords.slice(0, 1), barriers: [], strengths: [] };
  assert.ok(validateSearch(fewer, context).some((e) => e.includes('取り直していない')));
});

test('擬似訪問者: 判断の問いは、検討型 3〜6 件・当日型 0〜3 件。仮の入口は検索結果を経ない', () => {
  const document = makeVisitors();
  document.visitors[0].questions = ['総額はいくらか', '今日から使えるか', '解約できるか', '電話が来るか'];
  assert.ok(validateVisitors(document, { profile: makeProfile(), search: makeSearch(), ai: null, siteUrl: SITE_URL }).some((e) => e.includes('当日型では 0〜3 件')));
  const provisional = /** @type {any} */ (makeVisitors());
  provisional.visitors[0].provisionalEntry = provisional.visitors[0].entry;
  assert.ok(validateVisitors(provisional, { profile: makeProfile(), search: makeSearch(), ai: null, siteUrl: SITE_URL }).some((e) => e.includes('provisionalEntry')));
});
