import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeUrl, pageIdFor } from '../scripts/lib/run-paths.mjs';
import { extractJsonBlock } from '../scripts/lib/response.mjs';
import { renderReport } from '../scripts/lib/report.mjs';
import { renderProposal } from '../scripts/lib/proposal.mjs';
import { compareDiagnoses, scoreStages } from '../scripts/lib/score.mjs';
import { assessAiCrawlers, isAllowed, parseRobots } from '../scripts/lib/robots.mjs';
import { makeAi, makeDeliberatingWalk, makeProfile, makeSameDayWalk, makeSearch, makeVisitors, TOP, PRICING, SITE_URL } from './fixtures.mjs';
import { isSameOrganization, isSiteResult, normalizeSerp, renderSerpDigest, resolveListingUrl } from '../scripts/lib/search-data.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('同じページを指す URL は同じ識別子になる', () => {
  assert.equal(normalizeUrl('https://a.jp/x/#top'), 'https://a.jp/x');
  assert.equal(pageIdFor('https://a.jp/x/'), pageIdFor('https://a.jp/x#y'));
  assert.notEqual(pageIdFor('https://a.jp/x'), pageIdFor('https://a.jp/y'));
  assert.match(pageIdFor('https://a.jp/'), /^top-[0-9a-f]{6}$/);
  assert.match(pageIdFor('https://a.jp/products/price?plan=1'), /^products-price-plan-1-[0-9a-f]{6}$/);
});

test('返却の最後の json ブロックを取り出す', () => {
  const text = '説明\n```json\n{"a":1}\n```\n本文\n```json\n{"a":2}\n```\n';
  assert.deepEqual(extractJsonBlock(text), { kind: 'ok', value: { a: 2 } });
  assert.equal(extractJsonBlock('なし').kind, 'invalid');
});

test('エージェントとスキルの name がファイル名と一致し、スキルが参照するエージェントが揃う', () => {
  for (const file of readdirSync(join(root, 'agents'))) {
    const text = readFileSync(join(root, 'agents', file), 'utf8');
    assert.equal(/^name:\s*(.+)$/m.exec(text)?.[1].trim(), file.replace(/\.md$/, ''));
  }
  const skill = readFileSync(join(root, 'skills/webmarketing-review/SKILL.md'), 'utf8');
  assert.equal(/^name:\s*(.+)$/m.exec(skill)?.[1].trim(), 'webmarketing-review');
  for (const agent of new Set(skill.match(/webmarketing-review-[a-z]+(?:-[a-z]+)*/g))) {
    assert.ok(existsSync(join(root, 'agents', `${agent}.md`)), `${agent} の定義`);
  }
});

test('レポートは、要点（問題と解決案）を先に、同じ識別子の根拠と道のりを詳細に置く', () => {
  const walks = [{ ...makeSameDayWalk(), repeat: 1 }, { ...makeDeliberatingWalk(), repeat: 1 }];
  const pages = { [TOP]: { title: 'トップ', finalUrl: SITE_URL }, [PRICING]: { title: '料金', finalUrl: `${SITE_URL}pricing` } };
  const scores = scoreStages({ search: makeSearch(), ai: makeAi(), aiOverviews: [], visitors: makeVisitors().visitors, walks, repeats: 1 });
  const previousScores = scores.map((s) => (s.id === 'F4' ? { ...s, score: 2.0, band: { min: 2.0, max: 2.0 } } : s));
  const report = renderReport({
    url: SITE_URL,
    host: 'example.co.jp',
    executedAt: '2026-11-25T00:00:00Z',
    run: { methodVersion: 'def', repeats: 1, baseline: { runDir: 'results/example.co.jp/2026-11-01-1', methodVersion: 'abc' } },
    scores,
    comparison: compareDiagnoses({
      previous: { search: makeSearch(), ai: makeAi(), walks, scores: previousScores },
      current: { search: makeSearch(), ai: makeAi(), walks: [walks[0]], scores },
    }),
    searchApiCostUsd: 0.05,
    profile: makeProfile(),
    search: makeSearch(),
    ai: makeAi(),
    aiOverviews: [],
    robots: null,
    agreement: makeVisitors().agreement,
    visitors: makeVisitors().visitors,
    pages,
    walks,
    walls: [
      { id: 'W1', title: '料金で離れる', description: '初期費用', solutions: ['料金表を置く'], barrierIds: ['v1-b1', 'v2-b1'], visitorIds: ['v1', 'v2'], keywordIds: [], promptKeys: [], dropOff: true },
      { id: 'W2', title: '比較の検索に出ない', description: '比較記事', solutions: ['比較の受け皿を作る'], barrierIds: ['s-b1'], visitorIds: [], keywordIds: ['k2'], promptKeys: [], dropOff: true },
      { id: 'W3', title: 'AI が初期費用を誤って伝える', description: '料金の表が無い', solutions: ['初期費用を表で示す'], barrierIds: ['a-b1'], visitorIds: [], keywordIds: [], promptKeys: ['v1#0'], dropOff: false },
    ],
    synthesis: { overview: '全体像の文', strengths: ['資料請求が目立つ'], walls: [], verification: ['料金ページの離脱'] },
  });
  const [summary, detail] = report.split('\n## 詳細\n');
  for (const expected of [
    '## 要点',
    '全体像の文',
    '| W1 | 料金で離れる | サイトの中（2/2 人） | 離脱 |',
    '| W2 | 比較の検索に出ない | 検索結果（1/2 語） | 離脱 |',
    '| W3 | AI が初期費用を誤って伝える | AI の回答（1 問） | 勢いを削ぐ |',
    '| A3 | AI の紹介が、正しく、来たくなる内容か | AI の回答の約束 | 5.0 | — | 回答 1 | — | AI の紹介が事実と違う・古い 1 |',
    '### W1. 料金で離れる',
    '- 料金表を置く',
    '| F1 | 検索で見つけられるか | 表示 | 5.0 | — | 検索語 2 | — | 検索結果に出ない 1 |',
    '| F4 | 検討に必要な情報を十分に得られるか | 検討 | 5.0 | — | 判断の問い 3 | 2/2 | 不安 1・判断の問いへの答えが無い 1 |',
    '| F4 | 検討に必要な情報を十分に得られるか | 2.0 | 5.0 | +3.0 | 変化あり |',
    '壁の増減: 解消 1・新規 0・継続 3',
    '### 効いている点',
  ]) {
    assert.ok(summary.includes(expected), `要点: ${expected}`);
  }
  assert.ok(summary.includes('設定: 前提と擬似訪問者は、使う人と合意したもの'));
  assert.ok(summary.includes('前回の診断: results/example.co.jp/2026-11-01-1（前提・擬似訪問者・検索語を引き継いだ。手法の版は前回（abc）と違う）'));
  assert.ok(!summary.includes('見えたこと'), '要点に根拠の細部を出さない');
  for (const expected of [
    '#### W1. 料金で離れる',
    '- **AI の回答（ChatGPT）** v1 の問い「勤怠クラウドの初期費用はいくら？」（回答 1 件）: AI の紹介が事実と違う・古い / 勢いを削ぐ',
    '| v2 | 従業員 15 人の会社に合う勤怠管理のクラウドはどれ？ | 出さない | ChatGPT | 0/1 | 0/1 | — |',
    '| v1 | 勤怠クラウドの初期費用はいくら？ | 出した | ChatGPT | 1/1 | 1/1 | W3 |',
    '- 判断の問いへの答えが無い: v2-b1 → W1',
    '**v1（当日型）** 1 本目・1 回目の訪問・手順 2',
    '##### 1 本目',
    '**検索「勤怠管理 クラウド 比較」**（月 1900）: 検索結果に出ない / 離脱',
    '  - その後: 離れる',
    '### 検索の入口',
    '| 勤怠管理 クラウド 比較 |',
    'クリックした結果の約束: 勤怠クラウドの料金',
    '###### 2 回目の訪問',
    '| いくらかかるか |',
    '### この診断の限界',
    '検索しそうな言葉（設定）: 「勤怠クラウド 料金」',
  ]) {
    assert.ok(detail.includes(expected), `詳細: ${expected}`);
  }
  assert.match(detail, /^\d+\. \[料金\]\(.+\).* → W1$/m, '道のりの手順から問題を辿れる');
  const headings = report.split('\n').filter((line) => /^#+ /.test(line)).map((line) => line.match(/^#+/)?.[0].length ?? 0);
  assert.equal(headings.filter((level) => level === 1).length, 1);
  headings.forEach((level, index) => assert.ok(index === 0 || level <= headings[index - 1] + 1, '見出しの階層が飛ばない'));
});

test('検索結果を、サイトの結果の印つきで読む量を抑えた形にする', () => {
  const serp = normalizeSerp(
    {
      keyword: '顧客管理 ツール',
      device: 'desktop',
      items: [
        { type: 'paid', rank_absolute: 1, domain: 'rival.jp', url: 'https://rival.jp/lp', title: '顧客管理なら', description: '無料' },
        { type: 'organic', rank_absolute: 2, domain: 'kintone.cybozu.co.jp', url: 'https://kintone.cybozu.co.jp/x', title: 'kintone', description: 'ノーコード' },
        { type: 'people_also_ask', items: [{ title: '無料の顧客管理は？' }] },
        { type: 'related_searches', items: ['顧客管理 エクセル'] },
        {
          type: 'ai_overview',
          rank_absolute: 3,
          items: [{ text: 'kintone は業務アプリを作れる', references: [{ url: 'https://kintone.cybozu.co.jp/about/', domain: 'kintone.cybozu.co.jp', title: 'kintone とは' }] }],
          references: [{ url: 'https://rival.jp/blog', domain: 'rival.jp', title: '比較' }],
        },
      ],
    },
    'kintone.cybozu.co.jp',
  );
  assert.deepEqual(serp.listings.map((l) => [l.type, l.isSite]), [['paid', false], ['organic', true]]);
  assert.deepEqual(serp.questions, ['無料の顧客管理は？']);
  assert.deepEqual(serp.related, ['顧客管理 エクセル']);
  assert.deepEqual(serp.features, ['ai_overview']);
  assert.equal(serp.aiOverview?.siteCited, true);
  assert.deepEqual(serp.aiOverview?.references.map((r) => r.domain), ['rival.jp', 'kintone.cybozu.co.jp']);
  assert.equal(serp.aiOverview?.text, 'kintone は業務アプリを作れる');
  const digest = renderSerpDigest(serp);
  assert.ok(digest.includes('2. ★［自然検索］kintone'));
  assert.ok(digest.includes('［AI による概要］'));
  assert.ok(digest.includes('AI による概要: 出典 2 件（★ 診断対象のサイトが出典に含まれる）'));
});

test('診断対象のサイトと、同じ組織の別のサイトを分けて見分ける', () => {
  assert.equal(isSiteResult('https://www.example.com/a', 'example.com'), true);
  assert.equal(isSiteResult('https://lp.example.com/a', 'www.example.com'), true);
  assert.equal(isSiteResult('https://www.example-group.co.jp/', 'rc.example-group.co.jp'), false);
  assert.equal(isSameOrganization('https://www.example-group.co.jp/', 'rc.example-group.co.jp'), true);
  assert.equal(isSameOrganization('https://office.cybozu.co.jp/', 'kintone.cybozu.co.jp'), true);
  assert.equal(isSameOrganization('https://rival.co.jp/', 'kintone.cybozu.co.jp'), false);
  assert.equal(isSameOrganization('https://a.example.com/', 'b.example.com'), true);
});

test('暗号化された転送の URL は、表示の階層から行き先を推定する', () => {
  assert.deepEqual(
    resolveListingUrl({ url: 'https://google.com/goto?url=CAES', domain: 'google.com', breadcrumb: 'https://www.example-career.co.jp › newsroom › news' }),
    { url: 'https://www.example-career.co.jp/newsroom/news', domain: 'example-career.co.jp', approximate: true },
  );
  assert.deepEqual(
    resolveListingUrl({ url: 'https://google.com/goto?url=CAES', domain: 'google.com', breadcrumb: 'https://doda.jp › キーワードトップ' }),
    { url: 'https://doda.jp/', domain: 'doda.jp', approximate: true },
  );
  assert.equal(resolveListingUrl({ url: 'https://google.com/goto?url=C', breadcrumb: 'https://www.tempstaff.co.jp › ...' }).url, 'https://www.tempstaff.co.jp/');
  assert.deepEqual(resolveListingUrl({ url: 'https://a.jp/x', domain: 'a.jp' }), { url: 'https://a.jp/x', domain: 'a.jp', approximate: false });
});

test('使う人に示す設定の案が、前提・擬似訪問者・検索しそうな言葉・確かめてほしいことを含む', () => {
  const text = renderProposal({ profile: makeProfile(), visitors: makeVisitors().visitors, planned: { search: true, ai: false }, baseline: null });
  for (const expected of ['## 診断の設定（案）', '主たる利用者: 中小企業の総務', '〔推定〕', '#### v1. 当日型', '検索しそうな言葉: 「勤怠クラウド 料金」', 'AI に聞きそうなこと（名前を出す）: 「勤怠クラウドの初期費用はいくら？」', '来る経路: 検索結果から', '名前の表記（AI の回答・検索語に名前が出たかの判定に使う）: 「勤怠クラウド」', '### 確かめてほしいこと', '有料の API']) {
    assert.ok(text.includes(expected), expected);
  }
  assert.ok(!renderProposal({ profile: makeProfile(), visitors: makeVisitors().visitors, planned: { search: false, ai: false }, baseline: null }).includes('有料の API'));
  const carried = renderProposal({ profile: makeProfile(), visitors: makeVisitors().visitors, planned: { search: false, ai: false }, baseline: { runDir: 'results/example.co.jp/2026-11-01-1', methodVersion: 'abc' } });
  assert.ok(carried.includes('前回の診断（results/example.co.jp/2026-11-01-1）から引き継いだ'));
  assert.ok(carried.includes('入口は、今回の検索結果'));
});

test('robots.txt から、AI の検索のクローラーと学習のクローラーの許可を分けて判定する', () => {
  const text = [
    'User-agent: GPTBot',
    'Disallow: /',
    '',
    'User-agent: PerplexityBot',
    'User-agent: Claude-SearchBot',
    'Disallow: /private/',
    '',
    'User-agent: *',
    'Disallow: /',
    'Allow: /$',
  ].join('\n');
  const result = Object.fromEntries(assessAiCrawlers({ status: 200, text }).map((c) => [c.token, c]));
  assert.equal(result.GPTBot.allowed, false);
  assert.equal(result.GPTBot.purpose, 'training');
  assert.equal(result.PerplexityBot.allowed, true);
  assert.equal(result['Claude-SearchBot'].allowed, true);
  assert.equal(result['OAI-SearchBot'].allowed, true); // * の群の Allow: /$ が Disallow: / より長い
  assert.equal(isAllowed(parseRobots(text), 'OAI-SearchBot', '/service/'), false);
  assert.ok(assessAiCrawlers({ status: 404, text: '' }).every((c) => c.allowed));
  assert.ok(assessAiCrawlers({ status: 503, text: '' }).every((c) => !c.allowed));
});
