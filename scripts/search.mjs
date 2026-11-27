#!/usr/bin/env node
/**
 * 検索の API と AI の回答の API を呼ぶ。検索の段と AI の段の主体が使う唯一の経路である。
 *
 *   serp     --keyword <語> [--device desktop|mobile]  Google の検索結果（日本）
 *   suggest  --keyword <語>                           サジェスト
 *   volume   --keywords <語,語,...>                   検索数の目安（Google 広告由来）
 *   ranked   --domain <ドメイン>                      そのドメインが順位を持つ語（自然検索・広告）
 *   ads      --domain <ドメイン>                      Google 広告の透明性センターに載る、そのドメインの検索広告（日本・直近 30 日）
 *   ai-chatgpt --prompt <問い> --repeat <n>          ChatGPT の画面の回答と出典（日本・日本語）。同じ問いの n 回目
 *   ai-gemini  --prompt <問い> --repeat <n>          Gemini の画面の回答と出典（日本・日本語）
 *
 * 共通: --run-dir <記録のディレクトリ> --site <診断対象の URL>
 *
 * 使う人との合意が記録され、そこでその段を行うと決めた実行（record-agreement.mjs --search / --ai）でなければ、
 * 認証情報も記録済みの結果も見ずに refused で終わる。AI の段を行う実行では、検索結果の AI による概要を非同期の分まで取る。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseArgs, runSafelyAsync } from './lib/cli.mjs';
import { CREDENTIALS_FILE, JAPAN, loadCredentials, runQueuedTask, runTask } from './lib/dataforseo.mjs';
import { LIMITS, SEARCH_DIR, cacheKey, readCached, readLedger, recordCall, withinLimit } from './lib/ledger.mjs';
import { stageRefusal } from './lib/records.mjs';
import { VISITORS_FILE, readRecord } from './lib/run-paths.mjs';
import {
  normalizeAdsTransparency,
  normalizeAiAnswer,
  normalizeRankedKeywords,
  normalizeSerp,
  normalizeSuggestions,
  normalizeVolumes,
  renderAiAnswerDigest,
  renderSerpDigest,
} from './lib/search-data.mjs';

const [command, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);

const ADS_WAIT_MS = 4 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** @param {Date} date */
const ymd = (date) => date.toISOString().slice(0, 10);

/**
 * @typedef {{ stage: 'search' | 'ai', kind: import('./lib/ledger.mjs').CallKind, endpoint: string, getEndpoint?: string, task: () => object, shape: (result: any[], site: string) => any, digest?: (data: any) => string }} Command
 */

const document = readRecord(String(args['run-dir'] ?? ''), VISITORS_FILE);
const aiStage = document?.agreement.aiStage === true;

/**
 * 同じ問いを繰り返して回答のぶれを測るため、何回目かを task に含める（記録済みの結果を取り違えない）。
 * @param {string} platform
 * @returns {Command}
 */
const aiCommand = (platform) => ({
  stage: 'ai',
  kind: 'llm',
  endpoint: `/v3/ai_optimization/${platform}/llm_scraper/live/advanced`,
  task: () => ({ ...JAPAN, keyword: String(args.prompt), tag: `repeat-${Number(args.repeat)}` }),
  shape: (result, site) => normalizeAiAnswer(result[0], new URL(site).hostname, platform),
  digest: renderAiAnswerDigest,
});

/** @type {Record<string, Command>} */
const COMMANDS = {
  serp: {
    stage: 'search',
    kind: 'serp',
    endpoint: '/v3/serp/google/organic/live/advanced',
    task: () => ({
      ...JAPAN,
      keyword: String(args.keyword),
      device: args.device === 'mobile' ? 'mobile' : 'desktop',
      depth: 10,
      ...(aiStage ? { load_async_ai_overview: true } : {}),
    }),
    shape: (result, site) => normalizeSerp(result[0], new URL(site).hostname),
    digest: renderSerpDigest,
  },
  suggest: {
    stage: 'search',
    kind: 'suggest',
    endpoint: '/v3/serp/google/autocomplete/live/advanced',
    task: () => ({ ...JAPAN, keyword: String(args.keyword) }),
    shape: (result) => ({ keyword: String(args.keyword), suggestions: normalizeSuggestions(result) }),
  },
  volume: {
    stage: 'search',
    kind: 'volume',
    endpoint: '/v3/keywords_data/google_ads/search_volume/live',
    task: () => ({ ...JAPAN, keywords: String(args.keywords).split(',').map((k) => k.trim()).filter(Boolean) }),
    shape: (result) => ({ volumes: normalizeVolumes(result) }),
  },
  ranked: {
    stage: 'search',
    kind: 'ranked',
    endpoint: '/v3/dataforseo_labs/google/ranked_keywords/live',
    task: () => ({ ...JAPAN, target: String(args.domain), limit: 100, item_types: ['organic', 'paid'] }),
    shape: (result) => ({ domain: String(args.domain), keywords: normalizeRankedKeywords(result) }),
  },
  ads: {
    stage: 'search',
    kind: 'ads',
    endpoint: '/v3/serp/google/ads_search/task_post',
    getEndpoint: '/v3/serp/google/ads_search/task_get/advanced',
    task: () => {
      const today = new Date();
      return {
        location_code: JAPAN.location_code,
        target: String(args.domain),
        platform: 'google_search',
        date_from: ymd(new Date(today.getTime() - 30 * DAY_MS)),
        date_to: ymd(today),
        depth: 40,
      };
    },
    shape: (result) => ({ domain: String(args.domain), ...normalizeAdsTransparency(result) }),
  },
  'ai-chatgpt': aiCommand('chat_gpt'),
  'ai-gemini': aiCommand('gemini'),
};

await runSafelyAsync(async () => {
  const runDir = String(args['run-dir'] ?? '');
  const site = String(args.site ?? '');
  const spec = COMMANDS[command ?? ''];
  const aiArgsMissing = spec?.stage === 'ai' && (typeof args.prompt !== 'string' || !Number.isInteger(Number(args.repeat)));
  if (!spec || aiArgsMissing || runDir.length === 0 || !/^https?:\/\//.test(site)) {
    return { kind: 'aborted', reason: '使い方が違う', usage: 'search.mjs <serp|suggest|volume|ranked|ads|ai-chatgpt|ai-gemini> --run-dir <dir> --site <URL> ...' };
  }
  const refusal = stageRefusal(document, spec.stage);
  if (refusal !== null) return { kind: 'refused', reason: refusal };
  const credentials = loadCredentials();
  if (credentials === null) {
    return { kind: 'unavailable', reason: `検索の API の認証情報が無い（環境変数 DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD、または ${CREDENTIALS_FILE}）` };
  }

  const task = spec.task();
  const key = cacheKey(spec.kind, task);
  const file = join(runDir, SEARCH_DIR, `${key}.json`);
  const digest = join(runDir, SEARCH_DIR, `${key}.md`);
  // 検索結果と AI の回答は要約（digest）を読ませ、返り値には中身を載せない。他は件数が少ないため中身を返す
  const reply = (/** @type {string} */ kind, /** @type {any} */ data, /** @type {number} */ cost) =>
    spec.digest ? { kind, file, digest, cost } : { kind, file, cost, data };

  const cached = readCached(runDir, key);
  if (cached !== null) return reply('cached', cached, 0);

  const ledger = readLedger(runDir);
  if (!withinLimit(ledger, spec.kind)) {
    return { kind: 'limit-reached', reason: `この診断で ${spec.kind} を呼べるのは ${LIMITS[spec.kind]} 回まで` };
  }
  const outcome = spec.getEndpoint
    ? await runQueuedTask(credentials, spec.endpoint, spec.getEndpoint, task, ADS_WAIT_MS)
    : await runTask(credentials, spec.endpoint, task);
  if (outcome.kind === 'pending') {
    recordCall(runDir, spec.kind, `${key}-pending`, { taskId: outcome.taskId }, outcome.cost);
    return { kind: 'pending', reason: '待ち行列の結果が上限の時間までに出なかった', taskId: outcome.taskId, cost: outcome.cost };
  }
  if (outcome.kind !== 'ok') return { kind: 'failed', reason: outcome.reason };

  const data = spec.shape(outcome.result, site);
  recordCall(runDir, spec.kind, key, data, outcome.cost);
  if (spec.digest) writeFileSync(digest, spec.digest(data));
  return reply('fetched', data, outcome.cost);
});
