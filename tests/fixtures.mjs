import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { pageIdFor } from '../scripts/lib/run-paths.mjs';

export const SITE_URL = 'https://example.co.jp/';
export const TOP = pageIdFor(SITE_URL);
export const PRICING = pageIdFor(`${SITE_URL}pricing`);

/** 取得済みのページ 2 つと画面 1 枚を持つ記録のディレクトリ */
export function makeRunDir() {
  const runDir = mkdtempSync(join(tmpdir(), 'wmr-test-'));
  mkdirSync(join(runDir, 'pages'));
  mkdirSync(join(runDir, 'screens'));
  mkdirSync(join(runDir, 'walks'));
  for (const id of [TOP, PRICING]) {
    writeFileSync(join(runDir, 'pages', `${id}.json`), JSON.stringify({ id, title: id, finalUrl: `${SITE_URL}${id}`, status: 200 }));
  }
  writeFileSync(join(runDir, 'screens', `${TOP}-desktop-1.jpg`), '');
  mkdirSync(join(runDir, 'search'));
  writeFileSync(join(runDir, 'search', 'serp-1.json'), '{}');
  writeFileSync(join(runDir, 'search', 'serp-2.json'), '{}');
  return runDir;
}

export function makeProfile() {
  return {
    siteSummary: '中小企業向けの勤怠管理サービスのサイト。',
    brandNames: ['勤怠クラウド'],
    siteTypes: ['service'],
    offerings: [{ name: '勤怠クラウド', description: '勤怠管理', evidence: [{ pageId: TOP, quote: '勤怠管理をかんたんに' }] }],
    audiences: [
      { id: 'a1', priority: 'primary', segment: '中小企業の総務', situation: '紙の出勤簿に困っている', source: 'inferred', evidence: [] },
    ],
    conversionGoals: [
      { id: 'g1', kind: 'primary', label: '無料体験の申し込み', entry: { pageId: TOP, quote: '無料で試す' }, source: 'site' },
      { id: 'g2', kind: 'micro', label: '資料のダウンロード', entry: null, source: 'inferred' },
    ],
    alternatives: [{ description: '表計算での管理', source: 'inferred' }],
    unknowns: [],
  };
}

const checks = { relevance: 'ok', clarity: 'ok', value: 'ok', anxiety: 'n/a', effort: 'ok', prompt: 'ok' };

export function makeSameDayWalk() {
  return {
    visitorId: 'v1',
    sessions: [
      {
        session: 1,
        entryUrl: SITE_URL,
        arrival: '製品名で検索して',
        steps: [
          { n: 1, pageId: TOP, seen: 'トップ', checks, thought: '料金を見たい', action: { type: 'follow', target: '料金', url: `${SITE_URL}pricing`, reason: '料金の文字' } },
          { n: 2, pageId: PRICING, seen: '料金', checks: { ...checks, anxiety: 'fail' }, thought: '初期費用が分からない', action: { type: 'leave', reason: '費用が読めない' } },
        ],
        answers: [],
        takeaway: null,
        outcome: { result: 'left', summary: '料金で離れた' },
      },
    ],
    barriers: [
      {
        id: 'v1-b1',
        session: 1,
        step: 2,
        pageId: PRICING,
        factor: 'anxiety',
        effect: 'drop-off',
        observation: '初期費用の記載が無い',
        why: '総額が読めない',
        recommendation: '初期費用を明記する',
      },
    ],
    strengths: [],
    notes: [],
  };
}

export function makeDeliberatingWalk() {
  return {
    visitorId: 'v2',
    sessions: [
      {
        session: 1,
        entryUrl: SITE_URL,
        arrival: '検索して',
        steps: [{ n: 1, pageId: TOP, seen: 'トップ', checks, thought: '資料をもらう', action: { type: 'micro-conversion', target: '資料請求', reason: '比較したい' } }],
        answers: [
          { question: 'いくらかかるか', answered: 'no', pageId: null, note: '料金が無い' },
          { question: '十数人の会社でも使えるか', answered: 'yes', pageId: TOP, note: '10 名からと書かれている' },
          { question: '紙の出勤簿から移すのは大変か', answered: 'partly', pageId: TOP, note: '移行の支援はあるが手順は無い' },
        ],
        takeaway: 'サービス資料',
        outcome: { result: 'micro-converted', summary: '資料を得た' },
      },
      {
        session: 2,
        entryUrl: SITE_URL,
        arrival: '社名で検索して戻った',
        steps: [{ n: 1, pageId: TOP, seen: 'トップ', checks, thought: '申し込む', action: { type: 'primary-action', target: '無料で試す', reason: '決めた' } }],
        answers: [],
        takeaway: null,
        outcome: { result: 'reached-action', summary: '申し込みへ' },
      },
    ],
    barriers: [
      {
        id: 'v2-b1',
        session: 1,
        step: 1,
        pageId: TOP,
        factor: 'missing-answer',
        effect: 'slow-down',
        observation: '料金のページへの導線が無い',
        why: '費用が分からない',
        screenshot: `screens/${TOP}-desktop-1.jpg`,
        recommendation: '料金の目安を示す',
      },
    ],
    strengths: [{ pageId: TOP, summary: '資料請求が目立つ' }],
    notes: [],
  };
}

export function makeVisitors() {
  return {
    agreement: { status: 'agreed', note: '主たる利用者を中小企業の総務とすることで合意', searchStage: true, aiStage: true },
    visitors: [
      {
        id: 'v1',
        label: '当日型',
        audienceId: 'a1',
        goalId: 'g1',
        intent: 'same-day',
        awareness: 'most-aware',
        device: 'desktop',
        persona: '決めかけている総務課長',
        forces: { push: '集計が手作業', pull: '自動集計', anxiety: '移行の手間', habit: '紙に慣れている' },
        searchQueries: ['勤怠クラウド 料金'],
        aiPrompts: [{ text: '勤怠クラウドの初期費用はいくら？', named: true }],
        channel: 'search',
        entry: {
          url: SITE_URL,
          arrival: '「勤怠クラウド 料金」で検索し、自然検索の 1 位の「勤怠クラウドの料金」をクリックした',
          keyword: '勤怠クラウド 料金',
          result: 'organic',
          promise: '勤怠クラウドの料金 — 月額 300 円から',
          source: 'serp',
          approximate: false,
        },
        provisionalEntry: { url: SITE_URL, arrival: '製品名で検索して', keyword: null, result: 'none', promise: null, source: 'inferred', approximate: false },
        questions: [],
        successCondition: '無料体験を申し込む',
      },
      {
        id: 'v2',
        label: '検討型',
        audienceId: 'a1',
        goalId: 'g1',
        intent: 'deliberating',
        awareness: 'solution-aware',
        device: 'mobile',
        persona: '情報を集めている担当者',
        forces: { push: '残業の集計が大変', pull: '楽にしたい', anxiety: '費用', habit: '今の表計算' },
        searchQueries: ['勤怠管理 クラウド 比較'],
        aiPrompts: [{ text: '従業員 15 人の会社に合う勤怠管理のクラウドはどれ？', named: false }],
        channel: 'search',
        entry: { url: 'https://www.example.co.jp/', arrival: '比較記事から社名で来た', keyword: null, result: 'none', promise: null, source: 'inferred', approximate: false },
        provisionalEntry: { url: 'https://www.example.co.jp/', arrival: '比較記事から社名で来た', keyword: null, result: 'none', promise: null, source: 'inferred', approximate: false },
        questions: ['いくらかかるか', '十数人の会社でも使えるか', '紙の出勤簿から移すのは大変か'],
        successCondition: '候補に残すかを決める',
      },
    ]
  };
}

export function makeSearch() {
  return {
    performed: true,
    dataSources: ['DataForSEO'],
    keywords: [
      {
        id: 'k1',
        keyword: '勤怠クラウド 料金',
        audienceId: 'a1',
        awareness: 'most-aware',
        intentType: 'navigational',
        userIntent: 'website',
        volume: 320,
        source: 'api',
        expectation: '料金表',
        serpReading: '上位は公式の料金ページ',
        serpFile: 'search/serp-1.json',
        site: { organic: { rank: 1, url: SITE_URL, title: '勤怠クラウドの料金', description: '月額 300 円から', approximate: false }, paid: null },
        competitors: [{ domain: 'rival.jp', kind: 'paid', promise: '初期費用 0 円' }],
      },
      {
        id: 'k2',
        keyword: '勤怠管理 クラウド 比較',
        audienceId: 'a1',
        awareness: 'solution-aware',
        intentType: 'informational',
        userIntent: 'know',
        volume: 1900,
        source: 'api',
        expectation: '比較表',
        serpReading: '上位はすべて比較記事',
        serpFile: 'search/serp-2.json',
        site: { organic: null, paid: null },
        competitors: [],
      },
    ],
    barriers: [
      { id: 's-b1', keywordId: 'k2', factor: 'not-found', effect: 'drop-off', observation: '上位 10 件に出ない', why: '比べる候補に入らない', recommendation: '比較の観点のページを用意する' },
    ],
    strengths: [{ keywordId: 'k1', summary: '料金ページが 1 位' }],
    visitorEntries: [
      { visitorId: 'v1', keywordId: 'k1', result: 'organic' },
      { visitorId: 'v2', keywordId: 'k2', result: 'none' },
    ],
    notes: [],
  };
}

/** 案の段階の擬似訪問者。入口はすべて仮の入口で、合意はまだ */
export function makeDraftVisitors() {
  const document = makeVisitors();
  return {
    agreement: { status: 'pending', note: '', searchStage: false, aiStage: false },
    visitors: document.visitors.map((v) => ({ ...v, entry: v.provisionalEntry })),
  };
}

/** AI の段の記録（enrichAi を通った形）。v1 は名前を出して聞き、v2 は名前を出さずに聞いた */
export function makeAi() {
  const answer = { platform: 'chat_gpt', repeat: 1, model: 'gpt-x', checkedAt: '2026-11-26 00:00:00 +00:00' };
  return {
    performed: true,
    platforms: ['chat_gpt'],
    answers: [
      { ...answer, id: 'a1', visitorId: 'v1', prompt: 0, file: 'search/llm-1.json', text: '勤怠クラウドの初期費用はいくら？', named: true, mentioned: true, citedUrls: [`${SITE_URL}pricing`] },
      { ...answer, id: 'a2', visitorId: 'v2', prompt: 0, file: 'search/llm-2.json', text: '従業員 15 人の会社に合う勤怠管理のクラウドはどれ？', named: false, mentioned: false, citedUrls: [] },
    ],
    barriers: [
      {
        id: 'a-b1',
        answerIds: ['a1'],
        factor: 'ai-inaccurate',
        effect: 'slow-down',
        observation: '初期費用を 0 円と答えた（料金のページには 3 万円とある）',
        why: '想定より高いと分かり、AI の紹介を信じなくなる',
        recommendation: '料金のページに初期費用を表で示す',
      },
    ],
    strengths: [],
    visitorEntries: [],
    notes: [],
  };
}
