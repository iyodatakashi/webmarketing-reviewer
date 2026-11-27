/**
 * 前提・検索の段・AI の段・擬似訪問者・道のり・統合の記録の検証。形式はスキーマ、記録どうしの参照と道のりの決まりはここで確かめる。
 * 意味の判断はしない。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateAgainstSchema } from './json-schema.mjs';
import { pageIdFor } from './run-paths.mjs';
import { isSiteResult } from './search-data.mjs';

/** @param {string} name */
const loadSchema = (name) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../schema/${name}.schema.json`, import.meta.url)), 'utf8'));

const PROFILE_SCHEMA = loadSchema('profile');
const SEARCH_SCHEMA = loadSchema('search');
const VISITORS_SCHEMA = loadSchema('visitors');
const WALK_SCHEMA = loadSchema('walk');
const AI_SCHEMA = loadSchema('ai');
const SYNTHESIS_SCHEMA = loadSchema('synthesis');

export const MAX_VISITORS = 4;
export const MAX_STEPS_PER_SESSION = 12;

const MAX_AI_PROMPTS = 2;
// DataForSEO の LLM Scraper の keyword は 2000 字まで。相談の形の問いとして十分な長さに抑える
const MAX_AI_PROMPT_LENGTH = 500;
const INTENT_LABEL = /** @type {Record<string, string>} */ ({ 'same-day': '当日型', deliberating: '検討型' });
const OUTCOME_OF_LAST_ACTION = /** @type {Record<string, string>} */ ({
  'primary-action': 'reached-action',
  'micro-conversion': 'micro-converted',
  'end-visit': 'returning-later',
  leave: 'left',
});

/**
 * @param {string[]} errors
 * @param {string[]} ids
 * @param {string} label
 */
function requireUnique(errors, ids, label) {
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) errors.push(`${label} の id ${id} が重複している`);
    seen.add(id);
  }
}

/**
 * @param {any} profile
 * @param {{ pageIds: readonly string[], siteUrl: string }} context
 * @returns {string[]}
 */
export function validateProfile(profile, { pageIds, siteUrl }) {
  const errors = validateAgainstSchema(profile, PROFILE_SCHEMA);
  if (errors.length > 0) return errors;
  const pages = new Set(pageIds);
  const checkEvidence = (/** @type {any} */ evidence, /** @type {string} */ at) => {
    if (!pages.has(evidence.pageId)) errors.push(`${at}: 取得していないページ ${evidence.pageId} を指している`);
  };

  requireUnique(errors, profile.audiences.map((/** @type {any} */ a) => a.id), 'audiences');
  requireUnique(errors, profile.conversionGoals.map((/** @type {any} */ g) => g.id), 'conversionGoals');

  profile.offerings.forEach((/** @type {any} */ o, /** @type {number} */ i) =>
    o.evidence.forEach((/** @type {any} */ e) => checkEvidence(e, `offerings[${i}].evidence`)),
  );
  profile.audiences.forEach((/** @type {any} */ a) => a.evidence.forEach((/** @type {any} */ e) => checkEvidence(e, `audiences ${a.id}`)));
  profile.conversionGoals.forEach((/** @type {any} */ g) => {
    if (g.entry !== null) checkEvidence(g.entry, `conversionGoals ${g.id}.entry`);
  });

  const primaryAudiences = profile.audiences.filter((/** @type {any} */ a) => a.priority === 'primary');
  if (primaryAudiences.length !== 1) errors.push('主たる利用者（priority: primary）はちょうど 1 つ置く');
  if (!profile.conversionGoals.some((/** @type {any} */ g) => g.kind === 'primary')) {
    errors.push('主たるコンバージョン（kind: primary）が無い');
  }

  return errors;
}

/**
 * @param {any} search
 * @param {{ profile: any, visitors: readonly any[], runDir: string, baselineSearch: any }} context
 *   baselineSearch は、前回の診断を引き継いだときの前回の検索の段の記録（引き継いでいなければ null）
 * @returns {string[]}
 */
export function validateSearch(search, { profile, visitors, runDir, baselineSearch }) {
  const errors = validateAgainstSchema(search, SEARCH_SCHEMA);
  if (errors.length > 0) return errors;
  if (!search.performed) {
    if (!search.skipReason) errors.push('検索の段を行わなかった場合は skipReason を書く');
    if (search.keywords.length > 0 || search.barriers.length > 0 || search.visitorEntries.length > 0) {
      errors.push('検索の段を行わなかった場合は keywords・barriers・visitorEntries を空にする');
    }
    return errors;
  }
  requireUnique(errors, search.keywords.map((/** @type {any} */ k) => k.id), 'keywords');
  requireUnique(errors, search.barriers.map((/** @type {any} */ b) => b.id), 'barriers');
  const audiences = new Set(profile.audiences.map((/** @type {any} */ a) => a.id));
  const keywords = new Map(search.keywords.map((/** @type {any} */ k) => [k.id, k]));
  for (const keyword of search.keywords) {
    if (!audiences.has(keyword.audienceId)) errors.push(`keywords ${keyword.id}: 利用者 ${keyword.audienceId} が無い`);
    if (keyword.serpFile !== null && !existsSync(join(runDir, keyword.serpFile))) {
      errors.push(`keywords ${keyword.id}: 検索結果の記録 ${keyword.serpFile} が無い`);
    }
    if (keyword.source === 'api' && keyword.serpFile === null) errors.push(`keywords ${keyword.id}: API で調べた語は serpFile を持つ`);
  }
  if (!search.keywords.some((/** @type {any} */ k) => k.intentType === 'navigational')) {
    errors.push('再訪の入口を見るため、指名の検索（intentType: navigational）を少なくとも 1 つ調べる');
  }
  for (const barrier of search.barriers) {
    const keyword = keywords.get(barrier.keywordId);
    if (!keyword) {
      errors.push(`barriers ${barrier.id}: 検索語 ${barrier.keywordId} が無い`);
      continue;
    }
    const shown = keyword.site.organic !== null || keyword.site.paid !== null;
    if (barrier.factor === 'not-found' && shown) errors.push(`barriers ${barrier.id}: サイトが出ている語に not-found を置けない`);
    if (barrier.factor === 'ad-mismatch' && keyword.site.paid === null) errors.push(`barriers ${barrier.id}: 広告が出ていない語に ad-mismatch を置けない`);
    if (barrier.factor === 'snippet-mismatch' && keyword.site.organic === null) {
      errors.push(`barriers ${barrier.id}: 自然検索に出ていない語に snippet-mismatch を置けない`);
    }
  }
  for (const strength of search.strengths) {
    if (!keywords.has(strength.keywordId)) errors.push(`strengths: 検索語 ${strength.keywordId} が無い`);
  }
  const entered = new Set();
  for (const entry of search.visitorEntries) {
    const at = `visitorEntries ${entry.visitorId}`;
    if (!visitors.some((/** @type {any} */ v) => v.id === entry.visitorId)) errors.push(`${at}: 擬似訪問者が無い`);
    if (entered.has(entry.visitorId)) errors.push(`${at}: 1 人に 1 件だけ書く`);
    entered.add(entry.visitorId);
    const keyword = keywords.get(entry.keywordId);
    if (!keyword) errors.push(`${at}: 検索語 ${entry.keywordId} が無い`);
    else if (entry.result !== 'none' && keyword.site[entry.result] === null) {
      errors.push(`${at}: 「${keyword.keyword}」の検索結果に、このサイトの${entry.result === 'paid' ? '広告' : '自然検索の結果'}は無い`);
    }
  }
  for (const visitor of visitors.filter((/** @type {any} */ v) => v.channel === 'search')) {
    if (!entered.has(visitor.id)) errors.push(`visitorEntries: 擬似訪問者 ${visitor.id} の入口が無い`);
  }
  for (const visitor of visitors.filter((/** @type {any} */ v) => v.channel === 'ai')) {
    if (entered.has(visitor.id)) errors.push(`visitorEntries ${visitor.id}: AI から来る人（channel: ai）の入口は AI の段で選ぶ`);
  }
  if (baselineSearch === null) return errors;
  // 前回を引き継いだ診断: 前回と同じ検索語を取り直す。入口は、取り直した検索結果から選び直す
  if (!baselineSearch.performed) errors.push('前回の診断は検索の段を行っていないため、引き継いだ診断では検索の段を --skipped で記録する');
  const label = (/** @type {any} */ k) => `${k.audienceId}:${k.keyword}`;
  const previous = new Set(baselineSearch.keywords.map(label));
  const current = new Set(search.keywords.map(label));
  for (const k of previous) if (!current.has(k)) errors.push(`前回の検索語 ${k} を取り直していない`);
  for (const k of current) if (!previous.has(k)) errors.push(`前回に無い検索語 ${k} は足せない`);
  return errors;
}

/** AI の回答の取り方ごとの、その AI が回答の材料を集める検索のクローラー（robots.txt で締め出されていると出典に出られない） */
export const AI_PLATFORMS = /** @type {const} */ ({
  chat_gpt: { label: 'ChatGPT', crawler: 'OAI-SearchBot' },
  gemini: { label: 'Gemini', crawler: 'Googlebot' },
});

/** @param {string} text */
const flatten = (text) => text.normalize('NFKC').replace(/\s+/g, ' ').trim();

/**
 * AI の段の主体の返却を検証する。回答の中身（名前が挙がったか、出典にサイトがあるか）は判断させず、enrichAi が記録から決める。
 * @param {any} ai
 * @param {{ visitors: readonly any[], runDir: string, repeats: number }} context
 * @returns {string[]}
 */
export function validateAi(ai, { visitors, runDir, repeats }) {
  const errors = validateAgainstSchema(ai, AI_SCHEMA);
  if (errors.length > 0) return errors;
  if (!ai.performed) return ['AI の段を行わなかったなら、record-ai.mjs --skipped で記録する'];
  requireUnique(errors, ai.answers.map((/** @type {any} */ a) => a.id), 'answers');
  requireUnique(errors, ai.barriers.map((/** @type {any} */ b) => b.id), 'barriers');
  const answers = new Map(ai.answers.map((/** @type {any} */ a) => [a.id, a]));
  /** @type {Set<string>} */
  const seen = new Set();
  for (const answer of ai.answers) {
    const at = `answers ${answer.id}`;
    const visitor = visitors.find((v) => v.id === answer.visitorId);
    const prompt = visitor?.aiPrompts[answer.prompt];
    if (!prompt) {
      errors.push(`${at}: ${answer.visitorId} の問い ${answer.prompt} が無い`);
      continue;
    }
    if (!ai.platforms.includes(answer.platform)) errors.push(`${at}: platforms に無い AI ${answer.platform}`);
    const path = join(runDir, answer.file);
    if (!existsSync(path)) {
      errors.push(`${at}: 回答の記録 ${answer.file} が無い`);
      continue;
    }
    const recorded = JSON.parse(readFileSync(path, 'utf8'));
    if (flatten(String(recorded.prompt)) !== flatten(prompt.text)) {
      errors.push(`${at}: 回答の記録の問いが、${answer.visitorId} の問い「${prompt.text}」と違う`);
    }
    seen.add(`${answer.visitorId}#${answer.prompt}#${answer.platform}#${answer.repeat}`);
  }
  for (const visitor of visitors) {
    visitor.aiPrompts.forEach((/** @type {any} */ _, /** @type {number} */ index) => {
      for (const platform of ai.platforms) {
        for (let repeat = 1; repeat <= repeats; repeat += 1) {
          if (!seen.has(`${visitor.id}#${index}#${platform}#${repeat}`)) {
            errors.push(`${visitor.id} の問い ${index} の ${platform} の ${repeat} 回目の回答が無い`);
          }
        }
      }
    });
  }
  for (const item of [...ai.barriers, ...ai.strengths]) {
    for (const id of item.answerIds) if (!answers.has(id)) errors.push(`${item.id ?? 'strengths'}: 回答 ${id} が無い`);
  }
  /** @type {Set<string>} */
  const entered = new Set();
  for (const entry of ai.visitorEntries) {
    const at = `visitorEntries ${entry.visitorId}`;
    const visitor = visitors.find((v) => v.id === entry.visitorId);
    if (visitor?.channel !== 'ai') errors.push(`${at}: AI から来る人（channel: ai）だけが AI の回答から入る`);
    if (entered.has(entry.visitorId)) errors.push(`${at}: 1 人に 1 件だけ書く`);
    entered.add(entry.visitorId);
    const answer = /** @type {any} */ (answers.get(entry.answerId));
    if (!answer || answer.visitorId !== entry.visitorId) {
      errors.push(`${at}: その人の問いへの回答を指す`);
      continue;
    }
    if (!existsSync(join(runDir, answer.file))) continue;
    const data = JSON.parse(readFileSync(join(runDir, answer.file), 'utf8'));
    if (!data.sources.some((/** @type {any} */ s) => s.isSite && s.url === entry.url)) {
      errors.push(`${at}: url は、その回答の出典にあるこのサイトの URL にする`);
    }
    if (!flatten(data.text).includes(flatten(entry.promise))) errors.push(`${at}: promise は、回答の本文からそのまま引く`);
  }
  return errors;
}

/**
 * AI の段の返却に、回答の記録から決まる事実（問いの文、名前を出した問いか、本文に名前が出たか、出典にあるサイトの URL、モデル）と、
 * robots.txt の締め出しによる壁を足す。
 * @param {any} ai validateAi を通ったもの
 * @param {{ visitors: readonly any[], profile: any, runDir: string, robots: any }} context robots は robots.json（無ければ null）
 */
export function enrichAi(ai, { visitors, profile, runDir, robots }) {
  const answers = ai.answers.map((/** @type {any} */ answer) => {
    const data = JSON.parse(readFileSync(join(runDir, answer.file), 'utf8'));
    const prompt = visitors.find((v) => v.id === answer.visitorId).aiPrompts[answer.prompt];
    return {
      ...answer,
      text: prompt.text,
      named: prompt.named,
      mentioned: mentionsBrand(data.text, profile.brandNames),
      citedUrls: data.sources.filter((/** @type {any} */ s) => s.isSite).map((/** @type {any} */ s) => s.url),
      model: data.model,
      checkedAt: data.checkedAt,
    };
  });
  const blocked = robots === null ? [] : ai.platforms.filter((/** @type {'chat_gpt' | 'gemini'} */ p) =>
    robots.crawlers.some((/** @type {any} */ c) => c.token === AI_PLATFORMS[p].crawler && !c.allowed));
  const crawlerBarriers = blocked.map((/** @type {'chat_gpt' | 'gemini'} */ platform, /** @type {number} */ i) => ({
    id: `a-r${i + 1}`,
    answerIds: answers.filter((/** @type {any} */ a) => a.platform === platform).map((/** @type {any} */ a) => a.id),
    factor: 'ai-crawler-blocked',
    effect: 'drop-off',
    observation: `robots.txt（${robots.url}）が ${AI_PLATFORMS[platform].crawler} を締め出している`,
    why: `${AI_PLATFORMS[platform].label} は回答の材料を集めるときにこのサイトを取得できず、回答の出典にこのサイトを示せない`,
    recommendation: `robots.txt で ${AI_PLATFORMS[platform].crawler} を許可する（学習のためのクローラーとは別に扱える）`,
  }));
  return { ...ai, answers, barriers: [...ai.barriers, ...crawlerBarriers] };
}

/**
 * AI の段が選んだ回答の出典から、AI から来る人の入口を書き込む。選ばれなかった人は、仮の入口のままにする。
 * @param {readonly any[]} visitors
 * @param {any} ai enrichAi を通ったもの
 */
export function assignAiEntries(visitors, ai) {
  return visitors.map((visitor) => {
    const chosen = ai.visitorEntries.find((/** @type {any} */ e) => e.visitorId === visitor.id);
    if (!chosen) return visitor;
    const answer = ai.answers.find((/** @type {any} */ a) => a.id === chosen.answerId);
    return {
      ...visitor,
      entry: {
        url: chosen.url,
        arrival: `${AI_PLATFORMS[/** @type {'chat_gpt' | 'gemini'} */ (answer.platform)].label} に「${answer.text}」と聞き、回答の出典にあったこのサイトを開いた`,
        keyword: answer.id,
        result: 'ai',
        promise: chosen.promise,
        source: 'ai',
        approximate: false,
      },
    };
  });
}

/**
 * 検索の段が選んだ結果から、擬似訪問者の入口を書き込む。選ばれた結果が無い（none）訪問者は、仮の入口のままにする。
 * @param {readonly any[]} visitors
 * @param {any} search validateSearch を通ったもの
 * @returns {any[]}
 */
export function assignEntries(visitors, search) {
  const keywords = new Map(search.keywords.map((/** @type {any} */ k) => [k.id, k]));
  const chosen = new Map(search.visitorEntries.map((/** @type {any} */ e) => [e.visitorId, e]));
  return visitors.map((visitor) => {
    const entry = chosen.get(visitor.id);
    if (!entry || entry.result === 'none') return visitor;
    const keyword = keywords.get(entry.keywordId);
    const listing = keyword.site[entry.result];
    const where = entry.result === 'paid' ? '広告' : `自然検索の ${listing.rank ?? '?'} 位`;
    return {
      ...visitor,
      entry: {
        url: listing.url,
        arrival: `「${keyword.keyword}」で検索し、${where}の「${listing.title}」をクリックした`,
        keyword: keyword.keyword,
        result: entry.result,
        promise: [listing.title, listing.description].filter(Boolean).join(' — '),
        source: keyword.source === 'data' ? 'data' : 'serp',
        approximate: listing.approximate,
      },
    };
  });
}

/**
 * @param {any} document visitors.json
 * @param {{ profile: any, search: any, ai: any, siteUrl: string }} context
 *   ai は AI の段の記録（まだ無ければ null）
 * @returns {string[]}
 */
export function validateVisitors(document, { profile, search, ai, siteUrl }) {
  const errors = validateAgainstSchema(document, VISITORS_SCHEMA);
  if (errors.length > 0) return errors;
  for (const visitor of document.visitors) {
    const at = `visitors ${visitor.id}`;
    if (visitor.searchQueries.length > 3) errors.push(`${at}: 検索しそうな言葉は 3 個まで`);
    if (visitor.aiPrompts.length > MAX_AI_PROMPTS) errors.push(`${at}: AI に聞きそうな問い（aiPrompts）は ${MAX_AI_PROMPTS} 件まで`);
    for (const prompt of visitor.aiPrompts) {
      if (prompt.text.length > MAX_AI_PROMPT_LENGTH) errors.push(`${at}: AI に聞きそうな問いは ${MAX_AI_PROMPT_LENGTH} 字まで`);
      if (mentionsBrand(prompt.text, profile.brandNames) !== prompt.named) {
        errors.push(`${at}: 問い「${prompt.text}」の named は、名前の表記（brandNames）を含むかと一致させる`);
      }
    }
    if (visitor.channel === 'ai' && visitor.aiPrompts.length === 0) errors.push(`${at}: AI から来る人（channel: ai）は aiPrompts を持つ`);
  }
  const visitors = document.visitors;
  requireUnique(errors, visitors.map((/** @type {any} */ v) => v.id), 'visitors');
  const audiences = new Set(profile.audiences.map((/** @type {any} */ a) => a.id));
  const goalKind = new Map(profile.conversionGoals.map((/** @type {any} */ g) => [g.id, g.kind]));
  const primaryAudience = profile.audiences.find((/** @type {any} */ a) => a.priority === 'primary')?.id;
  const keywords = new Map((search?.keywords ?? []).map((/** @type {any} */ k) => [k.keyword, k]));
  if (visitors.length > MAX_VISITORS) errors.push(`擬似訪問者は ${MAX_VISITORS} 人まで`);
  for (const visitor of visitors) {
    const at = `visitors ${visitor.id}`;
    if (!audiences.has(visitor.audienceId)) errors.push(`${at}: 利用者 ${visitor.audienceId} が無い`);
    const kind = goalKind.get(visitor.goalId);
    if (visitor.audienceId === primaryAudience && kind !== 'primary') {
      errors.push(`${at}: 主たる利用者の擬似訪問者の goalId は、主たるコンバージョン（primary）を指す`);
    } else if (kind !== 'primary' && kind !== 'secondary') {
      errors.push(`${at}: goalId は primary か secondary のコンバージョンを指す`);
    }
    const [min, max] = visitor.intent === 'deliberating' ? [3, 6] : [0, 3];
    if (visitor.questions.length < min || visitor.questions.length > max) {
      errors.push(`${at}: 判断の問い（questions）は、${INTENT_LABEL[visitor.intent]}では ${min}〜${max} 件`);
    }
    if (!isSiteResult(visitor.entry.url, new URL(siteUrl).hostname)) errors.push(`${at}: 入口 ${visitor.entry.url} が診断対象のサイトの外にある`);

    const provisional = visitor.provisionalEntry;
    if (provisional.result !== 'none' || provisional.keyword !== null || provisional.promise !== null || provisional.approximate) {
      errors.push(`${at}: 仮の入口（provisionalEntry）は検索結果を経ない入口にする`);
    }
    if (!isSiteResult(provisional.url, new URL(siteUrl).hostname)) errors.push(`${at}: 仮の入口 ${provisional.url} が診断対象のサイトの外にある`);
    const entry = visitor.entry;
    if ((entry.result === 'ai') !== (visitor.channel === 'ai') && entry.result !== 'none') {
      errors.push(`${at}: 入口は、来る経路（channel: ${visitor.channel}）の段の結果から選ぶ`);
    }
    if (entry.result === 'ai') {
      const answer = ai?.answers.find((/** @type {any} */ a) => a.id === entry.keyword);
      if (!answer || answer.visitorId !== visitor.id) errors.push(`${at}: AI から入る入口は、その人の問いへの回答（ai.json の answers の id）を指す`);
      else if (!answer.citedUrls.includes(entry.url)) errors.push(`${at}: 入口の url は、その回答の出典にあるこのサイトの URL にする`);
      if (entry.promise === null) errors.push(`${at}: AI から入る入口は、回答での紹介の文言（promise）を持つ`);
      continue;
    }
    if (entry.result === 'none') {
      if (entry.source === 'serp') errors.push(`${at}: 検索結果から入らない入口の source は serp にできない`);
      if (entry.approximate) errors.push(`${at}: 検索結果から入らない入口の approximate は false にする`);
      continue;
    }
    const keyword = entry.keyword === null ? undefined : keywords.get(entry.keyword);
    if (!keyword) {
      errors.push(`${at}: 検索結果から入る入口は、検索の段で調べた語（keywords の keyword）を指す`);
      continue;
    }
    const listing = keyword.site[entry.result];
    if (listing === null) errors.push(`${at}: 「${entry.keyword}」の検索結果に、このサイトの${entry.result === 'paid' ? '広告' : '自然検索の結果'}は無い`);
    else if (listing.url !== entry.url) errors.push(`${at}: 入口の url は、クリックした結果の行き先 ${listing.url} にする`);
    else if (listing.approximate !== entry.approximate) errors.push(`${at}: approximate は、クリックした結果の approximate と同じにする`);
    if (entry.promise === null) errors.push(`${at}: 検索結果から入る入口は、クリックした結果の文言（promise）を持つ`);
  }
  for (const intent of ['same-day', 'deliberating']) {
    if (!visitors.some((/** @type {any} */ v) => v.audienceId === primaryAudience && v.intent === intent)) {
      errors.push(`主たる利用者の擬似訪問者に、意図 ${intent} の人がいない`);
    }
  }
  return errors;
}

/**
 * @param {any} walk
 * @param {{ visitors: readonly any[], pageIds: readonly string[], runDir: string, visitorId: string }} context
 * @returns {string[]}
 */
export function validateWalk(walk, { visitors, pageIds, runDir, visitorId }) {
  const errors = validateAgainstSchema(walk, WALK_SCHEMA);
  if (errors.length > 0) return errors;
  if (walk.visitorId !== visitorId) errors.push(`visitorId が ${visitorId} でない`);
  const visitor = visitors.find((/** @type {any} */ v) => v.id === walk.visitorId);
  if (!visitor) return [...errors, `擬似訪問者 ${walk.visitorId} は記録に無い`];
  const pages = new Set(pageIds);

  const sessions = walk.sessions;
  sessions.forEach((/** @type {any} */ s, /** @type {number} */ i) => {
    if (s.session !== i + 1) errors.push(`sessions[${i}]: session は 1 から順に振る`);
  });
  const expected =
    visitor.intent === 'same-day' ? 1 : sessions[0].outcome.result === 'left' ? 1 : 2;
  if (sessions.length !== expected) {
    errors.push(`訪問の回数が ${expected} でない（${visitor.intent === 'same-day' ? '当日型は 1 回' : '検討型は 1 回目で離れなければ 2 回'}）`);
  }

  for (const session of sessions) {
    const at = `session ${session.session}`;
    const steps = session.steps;
    if (steps.length > MAX_STEPS_PER_SESSION) errors.push(`${at}: 開いたページが ${MAX_STEPS_PER_SESSION} を超える`);
    steps.forEach((/** @type {any} */ step, /** @type {number} */ i) => {
      const stepAt = `${at} step ${step.n}`;
      if (step.n !== i + 1) errors.push(`${at}: 手順の n は 1 から順に振る`);
      if (!pages.has(step.pageId)) errors.push(`${stepAt}: 取得していないページ ${step.pageId}`);
      const last = i === steps.length - 1;
      if (last && step.action.type === 'follow') errors.push(`${stepAt}: 最後の手順が follow で終わっている`);
      if (!last && !['follow', 'micro-conversion'].includes(step.action.type)) {
        errors.push(`${stepAt}: 途中の手順は follow か micro-conversion に限る`);
      }
      if (step.action.type === 'follow') {
        if (!step.action.url) errors.push(`${stepAt}: follow に url が無い`);
        else if (!last && pageIdFor(step.action.url) !== steps[i + 1].pageId) {
          errors.push(`${stepAt}: follow の url と、次の手順で開いたページが一致しない`);
        }
      }
      if (step.action.type === 'leave') {
        const hasDropOff = walk.barriers.some(
          (/** @type {any} */ b) => b.session === session.session && b.step === step.n && b.effect === 'drop-off',
        );
        if (!hasDropOff) errors.push(`${stepAt}: 離れた手順に drop-off の壁が無い`);
      }
    });
    const lastAction = steps.at(-1).action.type;
    if (OUTCOME_OF_LAST_ACTION[lastAction] !== session.outcome.result) {
      errors.push(`${at}: 最後の動き ${lastAction} と結末 ${session.outcome.result} が対応しない`);
    }
    if (session.session === 1) {
      const answered = new Set(session.answers.map((/** @type {any} */ a) => a.question));
      for (const question of visitor.questions) {
        if (!answered.has(question)) errors.push(`${at}: 判断の問い「${question}」への answers が無い`);
      }
      session.answers.forEach((/** @type {any} */ a) => {
        if (a.pageId !== null && !pages.has(a.pageId)) errors.push(`${at}: answers が取得していないページ ${a.pageId} を指す`);
      });
    } else if (session.answers.length > 0) {
      errors.push(`${at}: 2 回目の訪問は answers を持たない`);
    }
    const takesAway = visitor.intent === 'deliberating' && session.session === 1;
    if (!takesAway && session.takeaway !== null) errors.push(`${at}: takeaway は検討型の 1 回目だけが持つ`);
  }

  requireUnique(errors, walk.barriers.map((/** @type {any} */ b) => b.id), 'barriers');
  for (const barrier of walk.barriers) {
    if (!barrier.id.startsWith(`${walk.visitorId}-b`)) errors.push(`barriers ${barrier.id}: id は ${walk.visitorId}-b<連番>`);
    const step = sessions[barrier.session - 1]?.steps[barrier.step - 1];
    if (!step) errors.push(`barriers ${barrier.id}: 指している手順が無い`);
    else if (step.pageId !== barrier.pageId) errors.push(`barriers ${barrier.id}: pageId が手順のページと一致しない`);
    else if (barrier.factor in step.checks && !['weak', 'fail'].includes(step.checks[barrier.factor])) {
      errors.push(`barriers ${barrier.id}: 壁の要因 ${barrier.factor} の、その手順の問いの答えを weak か fail にする（点の計算はその答えを使う）`);
    }
    if (barrier.screenshot !== undefined && !existsSync(join(runDir, barrier.screenshot))) {
      errors.push(`barriers ${barrier.id}: 画面 ${barrier.screenshot} が無い`);
    }
  }
  for (const strength of walk.strengths) {
    if (!pages.has(strength.pageId)) errors.push(`strengths: 取得していないページ ${strength.pageId}`);
  }
  return errors;
}

/**
 * 検索の段・AI の段（それぞれの API を含む）を行ってはならない理由。行ってよければ null。
 * 合意（または確認を飛ばしたこと）が記録され、そこでその段を行うと決めた実行だけが行える。
 * @param {any} document visitors.json の中身
 * @param {'search' | 'ai'} stage
 * @returns {string | null}
 */
export function stageRefusal(document, stage) {
  if (document === null || document.agreement.status === 'pending') {
    return '前提と擬似訪問者の案について、使う人との合意が記録されていない（record-agreement.mjs）';
  }
  if (stage === 'search' && !document.agreement.searchStage) {
    return 'この実行は、検索の段を行わないと記録されている（record-agreement.mjs --no-search）';
  }
  if (stage === 'ai' && !document.agreement.aiStage) return 'この実行は、AI の段を行わないと記録されている（record-agreement.mjs --no-ai）';
  return null;
}

/**
 * 文に、サイト（提供物）の名前の表記のどれかが含まれるか。全角・半角と大文字・小文字の違いは無視する。
 * @param {string} text
 * @param {readonly string[]} brandNames
 * @returns {boolean}
 */
export function mentionsBrand(text, brandNames) {
  const normalized = text.normalize('NFKC').toLowerCase();
  return brandNames.some((name) => normalized.includes(name.normalize('NFKC').toLowerCase()));
}

/**
 * 統合の対象となる壁の全件。道のりの壁は擬似訪問者に、検索の段の壁は検索語に帰属する。
 * AI の段の壁は、回答の問い（訪問者 × 問い）に帰属する。
 * @param {{ walks: readonly any[], search: any, ai: any }} context
 */
export function collectBarriers({ walks, search, ai }) {
  const answerOf = new Map(ai.answers.map((/** @type {any} */ a) => [a.id, a]));
  return [
    ...walks.flatMap((walk) =>
      walk.barriers.map((/** @type {any} */ b) => ({ ...b, origin: 'walk', visitorId: walk.visitorId })),
    ),
    ...search.barriers.map((/** @type {any} */ b) => ({ ...b, origin: 'search' })),
    ...ai.barriers.map((/** @type {any} */ b) => ({
      ...b,
      origin: 'ai',
      promptKeys: [...new Set(b.answerIds.map((/** @type {string} */ id) => `${answerOf.get(id).visitorId}#${answerOf.get(id).prompt}`))],
    })),
  ];
}

/**
 * @param {any} synthesis
 * @param {{ barriers: readonly any[] }} context collectBarriers の返り値
 * @returns {string[]}
 */
export function validateSynthesis(synthesis, { barriers }) {
  const errors = validateAgainstSchema(synthesis, SYNTHESIS_SCHEMA);
  if (errors.length > 0) return errors;
  requireUnique(errors, synthesis.walls.map((/** @type {any} */ w) => w.id), 'walls');

  const barrierIds = barriers.map((b) => b.id);
  /** @type {Map<string, number>} */
  const placed = new Map();
  for (const wall of synthesis.walls) {
    for (const id of wall.barrierIds) {
      if (!barrierIds.includes(id)) errors.push(`walls ${wall.id}: 壁 ${id} は道のりにも検索の段にも無い`);
      placed.set(id, (placed.get(id) ?? 0) + 1);
    }
  }
  for (const id of barrierIds) {
    const count = placed.get(id) ?? 0;
    if (count !== 1) errors.push(`壁 ${id} は、ちょうど 1 つの問題（walls）に入れる（現在 ${count}）`);
  }
  return errors;
}

/**
 * 問題（壁のまとまり）の重さ。離脱を含む > 現れた擬似訪問者・検索語・AI への問いが多い の順に重い。
 * 主たる利用者かどうかでは分けない（副の利用者が直面した問題も、それだけで軽い問題ではない）。
 * @param {any} synthesis
 * @param {{ barriers: readonly any[] }} context
 */
export function rankWalls(synthesis, { barriers }) {
  const byId = new Map(barriers.map((b) => [b.id, b]));
  return synthesis.walls
    .map((/** @type {any} */ wall, /** @type {number} */ order) => {
      const members = wall.barrierIds.map((/** @type {string} */ id) => byId.get(id));
      const visitorIds = [...new Set(members.filter((/** @type {any} */ b) => b.origin === 'walk').map((/** @type {any} */ b) => b.visitorId))];
      const keywordIds = [...new Set(members.filter((/** @type {any} */ b) => b.origin === 'search').map((/** @type {any} */ b) => b.keywordId))];
      const promptKeys = [...new Set(members.filter((/** @type {any} */ b) => b.origin === 'ai').flatMap((/** @type {any} */ b) => b.promptKeys))];
      const dropOff = members.some((/** @type {any} */ b) => b.effect === 'drop-off');
      return { ...wall, visitorIds, keywordIds, promptKeys, dropOff, order };
    })
    .sort(
      (/** @type {any} */ a, /** @type {any} */ b) =>
        Number(b.dropOff) - Number(a.dropOff) ||
        b.visitorIds.length + b.keywordIds.length + b.promptKeys.length - (a.visitorIds.length + a.keywordIds.length + a.promptKeys.length) ||
        a.order - b.order,
    )
    .map((/** @type {any} */ { order, ...wall }) => wall);
}
