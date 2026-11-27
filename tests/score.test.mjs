import { test } from 'node:test';
import assert from 'node:assert/strict';

import { compareDiagnoses, scoreStages, stageOfStep } from '../scripts/lib/score.mjs';
import { makeAi, makeDeliberatingWalk, makeSameDayWalk, makeSearch, makeVisitors } from './fixtures.mjs';

const walks = () => [
  { ...makeSameDayWalk(), repeat: 1 },
  { ...makeDeliberatingWalk(), repeat: 1 },
];
const score = (/** @type {any[]} */ w, repeats = 1) =>
  Object.fromEntries(scoreStages({ search: makeSearch(), ai: makeAi(), aiOverviews: [], visitors: makeVisitors().visitors, walks: w, repeats }).map((s) => [s.id, s]));

test('段階の点は、記録された事実から 10 点満点で決まる', () => {
  const s = score(walks());
  assert.equal(s.F1.score, 5); // 2 語のうち 1 語に出ている
  assert.equal(s.F2.score, 10);
  assert.equal(s.A1.score, 0); // 名前を出さない問い 1 件で、名前が挙がらなかった
  assert.equal(s.A2.score, 10); // 名前を出した問いの回答の出典にサイトがある
  assert.equal(s.A3.score, 5); // その回答に勢いを削ぐ壁（事実の誤り）
  assert.equal(s.F3.score, 10); // v1 の LP の手順の問いはすべて ok（v2 は LP で小さな行動を取ったため F6）
  assert.equal(s.F4.score, 5); // 判断の問いの答え: 得られない・得られた・一部
  assert.equal(s.F5.score, 10);
  assert.equal(s.F6.score, 10);
  assert.equal(s.F7.score, null); // 2 回目の最初のページで行動したため、再訪の手順が無い
  assert.deepEqual(s.F5.reached, { count: 1, total: 2 }); // v1 は検討で離れた
  assert.deepEqual(
    s.F4.reasons.map((/** @type {any} */ r) => [r.factor, r.barrierIds]),
    [['anxiety', ['v1-b1']], ['missing-answer', ['v2-b1']]],
  );
});

test('手順の段階: 行動の手順は最初のページでも行動、2 回目の行動の前は再訪', () => {
  const session = { session: 2 };
  assert.equal(stageOfStep(session, { n: 1, action: { type: 'primary-action' } }), 'F5');
  assert.equal(stageOfStep(session, { n: 1, action: { type: 'follow' } }), 'F7');
  assert.equal(stageOfStep({ session: 1 }, { n: 1, action: { type: 'follow' } }), 'F3');
  assert.equal(stageOfStep({ session: 1 }, { n: 2, action: { type: 'follow' } }), 'F4');
});

test('離脱した段階の単位は 0、手順の問いの weak は部分点になる', () => {
  const left = { ...makeSameDayWalk(), repeat: 1 };
  left.sessions[0].steps[0].checks = { ...left.sessions[0].steps[0].checks, clarity: 'weak', prompt: 'fail' };
  assert.equal(score([left]).F3.score, 7); // ok 3・weak 1・fail 1 → (3 + 0.5) / 5
  left.barriers.push({ ...left.barriers[0], id: 'v1-b2', step: 1, pageId: left.sessions[0].steps[0].pageId, factor: 'prompt', effect: 'drop-off' });
  assert.equal(score([left]).F3.score, 0);
});

test('繰り返しの幅は、本ごとの点の最小〜最大', () => {
  const second = { ...makeSameDayWalk(), repeat: 2 };
  second.sessions[0].steps[0].checks = { ...second.sessions[0].steps[0].checks, clarity: 'fail' };
  const s = score([walks()[0], second], 2);
  assert.deepEqual(s.F3.band, { min: 8, max: 10 });
  assert.equal(s.F3.score, 9);
});

test('前回との比較: 幅が重なればぶれの範囲内、壁は段階・訪問者・要因・ページで突き合わせる', () => {
  const previous = { search: makeSearch(), ai: makeAi(), walks: walks(), scores: Object.values(score(walks())) };
  const fixed = { ...makeSameDayWalk(), repeat: 1, barriers: [] };
  const current = { search: makeSearch(), ai: { ...makeAi(), barriers: [] }, walks: [fixed, walks()[1]], scores: Object.values(score([fixed, walks()[1]])) };
  const result = compareDiagnoses({ previous, current });
  assert.equal(result.stages.find((/** @type {any} */ s) => s.id === 'F1')?.verdict, 'within-noise');
  assert.deepEqual(result.resolved.map((r) => r.key), ['A3|v1#0|chat_gpt|ai-inaccurate', 'F4|v1|anxiety|' + makeSameDayWalk().barriers[0].pageId]);
  assert.equal(result.added.length, 0);
});
