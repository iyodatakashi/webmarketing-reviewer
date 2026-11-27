/**
 * 検索の API の呼び出しの帳簿。1 回の診断で呼べる回数に上限を設け、実際にかかった額を記録する。
 * 同じ問い合わせは取得し直さず、記録済みのものを返す（二重に課金しない）。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const SEARCH_DIR = 'search';
const LEDGER_FILE = 'ledger.json';

/** 1 回の診断で呼べる回数の上限 */
// llm: AI の回答（問い 8 件 × AI 2 種 × 繰り返し 3 回）
export const LIMITS = /** @type {const} */ ({ serp: 20, suggest: 12, volume: 2, ranked: 1, ads: 1, llm: 48 });

/**
 * @typedef {keyof typeof LIMITS} CallKind
 * @typedef {{ calls: Record<string, number>, costUsd: number, entries: { kind: string, key: string, cost: number, at: string }[] }} Ledger
 */

/**
 * @param {string} runDir
 * @returns {Ledger}
 */
export function readLedger(runDir) {
  const path = join(runDir, SEARCH_DIR, LEDGER_FILE);
  if (!existsSync(path)) return { calls: {}, costUsd: 0, entries: [] };
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * @param {CallKind} kind
 * @param {object} params
 * @returns {string}
 */
export function cacheKey(kind, params) {
  return `${kind}-${createHash('sha1').update(JSON.stringify(params)).digest('hex').slice(0, 10)}`;
}

/**
 * @param {string} runDir
 * @param {string} key
 * @returns {any | null}
 */
export function readCached(runDir, key) {
  const path = join(runDir, SEARCH_DIR, `${key}.json`);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

/**
 * @param {Ledger} ledger
 * @param {CallKind} kind
 * @returns {boolean}
 */
export function withinLimit(ledger, kind) {
  return (ledger.calls[kind] ?? 0) < LIMITS[kind];
}

/**
 * 呼び出しの結果と帳簿を書く。
 * @param {string} runDir
 * @param {CallKind} kind
 * @param {string} key
 * @param {any} record
 * @param {number} cost
 */
export function recordCall(runDir, kind, key, record, cost) {
  mkdirSync(join(runDir, SEARCH_DIR), { recursive: true });
  writeFileSync(join(runDir, SEARCH_DIR, `${key}.json`), `${JSON.stringify(record, null, 2)}\n`);
  const ledger = readLedger(runDir);
  ledger.calls[kind] = (ledger.calls[kind] ?? 0) + 1;
  ledger.costUsd = Math.round((ledger.costUsd + cost) * 1e6) / 1e6;
  ledger.entries.push({ kind, key, cost, at: new Date().toISOString() });
  writeFileSync(join(runDir, SEARCH_DIR, LEDGER_FILE), `${JSON.stringify(ledger, null, 2)}\n`);
}
