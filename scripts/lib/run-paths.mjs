/**
 * 診断の記録の置き場所。診断 1 回分を 1 つのディレクトリに置き、過去の記録を上書きしない。
 *
 *   <project>/results/<host>/<YYYY-MM-DD>-<n>/
 *     pages/<pageId>.json / .md   取得したページの記録と要約
 *     screens/<pageId>-<幅>-<n>.jpg
 *     profile.json                サイトの前提
 *     search/                     検索の API の返り値と帳簿
 *     search.json                 検索の段の結果（検索語・意図・見え方・壁）
 *     run.json                    この診断の手法の版と、引き継いだ前回の診断
 *     robots.json                 robots.txt での AI のクローラーの許可
 *     ai.json                     AI の段の結果（AI の回答・壁・入口）
 *     visitors.json               擬似訪問者
 *     walks/<visitorId>-<n>.json  擬似訪問者ごとの道のり（同じ訪問者の n 本目）
 *     diagnosis.json / report.md  統合した結果と、人が読むレポート
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const RECORD_ROOT = 'results';
export const PAGES_DIR = 'pages';
export const SCREENS_DIR = 'screens';
export const WALKS_DIR = 'walks';
export const PROFILE_FILE = 'profile.json';
export const SEARCH_FILE = 'search.json';
export const VISITORS_FILE = 'visitors.json';
export const DIAGNOSIS_FILE = 'diagnosis.json';
export const RUN_FILE = 'run.json';
export const ROBOTS_FILE = 'robots.json';
export const AI_FILE = 'ai.json';
export const REPORT_FILE = 'report.md';

/**
 * @param {string} projectDir
 * @param {string} host
 * @param {Date} now
 * @returns {string}
 */
export function nextRunId(projectDir, host, now) {
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const dir = join(projectDir, RECORD_ROOT, host);
  const used = (existsSync(dir) ? readdirSync(dir) : [])
    .map((name) => new RegExp(`^${date}-(\\d+)$`).exec(name)?.[1])
    .filter((n) => n !== undefined)
    .map(Number);
  return `${date}-${used.length === 0 ? 1 : Math.max(...used) + 1}`;
}

/**
 * 擬似訪問者の n 本目の道のりの記録のファイル名。
 * @param {string} visitorId
 * @param {number} repeat
 * @returns {string}
 */
export function walkFileName(visitorId, repeat) {
  return `${visitorId}-${repeat}.json`;
}

/**
 * 同じページを指す URL を同じ文字列にそろえる。断片（#...）と末尾の / を落とす。
 * @param {string} value
 * @returns {string}
 */
export function normalizeUrl(value) {
  const url = new URL(value);
  url.hash = '';
  if (url.pathname !== '/' && url.pathname.endsWith('/')) url.pathname = url.pathname.slice(0, -1);
  return url.toString();
}

/**
 * URL から決まるページの識別子。同じ URL は、どの擬似訪問者が取得しても同じ識別子になる。
 * @param {string} value
 * @returns {string}
 */
export function pageIdFor(value) {
  const normalized = normalizeUrl(value);
  const url = new URL(normalized);
  const slug = `${url.pathname}${url.search}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  const hash = createHash('sha1').update(normalized).digest('hex').slice(0, 6);
  return `${slug || 'top'}-${hash}`;
}

/**
 * @param {string} runDir
 * @returns {string[]}
 */
export function listPageIds(runDir) {
  const dir = join(runDir, PAGES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.replace(/\.json$/, ''))
    .sort();
}

/**
 * 記録済みの JSON を読む。無ければ null。
 * @param {string} runDir
 * @param {string} file
 * @returns {any}
 */
export function readRecord(runDir, file) {
  const path = join(runDir, file);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}
