import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assignAiEntries, enrichAi, mentionsBrand, validateAi } from '../scripts/lib/records.mjs';
import { normalizeAiAnswer } from '../scripts/lib/search-data.mjs';
import { SITE_URL, makeProfile, makeRunDir, makeVisitors } from './fixtures.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** v2 は AI から来る人。名前を出さずに聞いた問いの回答に、このサイトの料金のページが出典として挙がる */
const visitors = () => {
  const document = makeVisitors();
  document.visitors[1].channel = 'ai';
  return document.visitors;
};

const writeAnswers = (/** @type {string} */ runDir) => {
  const answer = (/** @type {string} */ prompt, /** @type {string} */ text, /** @type {any[]} */ sources) =>
    normalizeAiAnswer({ keyword: prompt, model: 'gpt-x', datetime: '2026-11-26', markdown: text, sources }, 'example.co.jp', 'chat_gpt');
  writeFileSync(join(runDir, 'search', 'llm-1.json'), JSON.stringify(answer('勤怠クラウドの初期費用はいくら？', '勤怠クラウドの初期費用は 0 円です。', [{ url: `${SITE_URL}pricing`, title: '料金' }])));
  writeFileSync(
    join(runDir, 'search', 'llm-2.json'),
    JSON.stringify(answer('従業員 15 人の会社に合う勤怠管理のクラウドはどれ？', '小さな会社なら勤怠クラウドが手軽です。', [{ url: `${SITE_URL}pricing`, title: '料金' }, { url: 'https://rival.jp/', title: '他社' }])),
  );
};

const returned = () => ({
  performed: true,
  platforms: ['chat_gpt'],
  answers: [
    { id: 'a1', visitorId: 'v1', prompt: 0, platform: 'chat_gpt', repeat: 1, file: 'search/llm-1.json' },
    { id: 'a2', visitorId: 'v2', prompt: 0, platform: 'chat_gpt', repeat: 1, file: 'search/llm-2.json' },
  ],
  barriers: [
    { id: 'a-b1', answerIds: ['a1'], factor: 'ai-inaccurate', effect: 'slow-down', observation: '初期費用を 0 円と答えた', why: '信じなくなる', recommendation: '初期費用を示す' },
  ],
  strengths: [],
  visitorEntries: [{ visitorId: 'v2', answerId: 'a2', url: `${SITE_URL}pricing`, promise: '小さな会社なら勤怠クラウドが手軽です' }],
  notes: [],
});

test('名前の表記は、全角・半角と大文字・小文字の違いを無視して探す', () => {
  assert.equal(mentionsBrand('ＫＩＮＴＯＮＥなら', ['kintone']), true);
  assert.equal(mentionsBrand('サイボウズの製品', ['kintone']), false);
});

test('AI の段: 回答がそろい、名前と出典は回答の記録から決まり、AI から来る人の入口が書き込まれる', () => {
  const runDir = makeRunDir();
  writeAnswers(runDir);
  assert.deepEqual(validateAi(returned(), { visitors: visitors(), runDir, repeats: 1 }), []);
  assert.ok(validateAi(returned(), { visitors: visitors(), runDir, repeats: 2 }).some((e) => e.includes('2 回目の回答が無い')));

  const robots = { url: `${SITE_URL}robots.txt`, crawlers: [{ token: 'OAI-SearchBot', allowed: false }] };
  const ai = enrichAi(returned(), { visitors: visitors(), profile: makeProfile(), runDir, robots });
  assert.deepEqual(
    ai.answers.map((/** @type {any} */ a) => [a.id, a.named, a.mentioned, a.citedUrls]),
    [['a1', true, true, [`${SITE_URL}pricing`]], ['a2', false, true, [`${SITE_URL}pricing`]]],
  );
  assert.equal(ai.barriers.at(-1).factor, 'ai-crawler-blocked');

  const entered = assignAiEntries(visitors(), ai);
  assert.equal(entered[1].entry.result, 'ai');
  assert.equal(entered[1].entry.url, `${SITE_URL}pricing`);
  assert.match(entered[1].entry.arrival, /ChatGPT に「従業員 15 人/);
  assert.equal(entered[0].entry.result, 'organic');
});

test('AI の段: 入口の文言は回答の本文から引き、出典に無い URL は選べない', () => {
  const runDir = makeRunDir();
  writeAnswers(runDir);
  const made = returned();
  made.visitorEntries[0].promise = '勤怠クラウドが一番です';
  made.visitorEntries[0].url = 'https://example.co.jp/other';
  const errors = validateAi(made, { visitors: visitors(), runDir, repeats: 1 });
  assert.ok(errors.some((e) => e.includes('本文からそのまま引く')));
  assert.ok(errors.some((e) => e.includes('出典にあるこのサイトの URL')));
});

test('AI の段を行わないと記録した実行では、AI の回答の API を呼ばず、記録も --skipped だけを受け付ける', () => {
  const runDir = makeRunDir();
  writeFileSync(join(runDir, 'visitors.json'), JSON.stringify(makeVisitors()));
  const run = (/** @type {string} */ script, /** @type {string[]} */ args) =>
    JSON.parse(
      spawnSync(process.execPath, [join(root, 'scripts', script), ...args], {
        encoding: 'utf8',
        input: '',
        env: { ...process.env, DATAFORSEO_LOGIN: 'dummy', DATAFORSEO_PASSWORD: 'dummy' },
      }).stdout,
    );
  run('record-agreement.mjs', ['--run-dir', runDir, '--skipped', '試し', '--search', '--no-ai']);
  assert.equal(run('search.mjs', ['ai-chatgpt', '--run-dir', runDir, '--site', SITE_URL, '--prompt', '勤怠', '--repeat', '1']).kind, 'refused');
  assert.equal(run('record-ai.mjs', ['--run-dir', runDir, '--url', SITE_URL]).kind, 'invalid');
  assert.equal(run('record-ai.mjs', ['--run-dir', runDir, '--url', SITE_URL, '--skipped', 'AI の段を行わない指定']).kind, 'recorded-skip');
  assert.equal(JSON.parse(readFileSync(join(runDir, 'ai.json'), 'utf8')).performed, false);
});
