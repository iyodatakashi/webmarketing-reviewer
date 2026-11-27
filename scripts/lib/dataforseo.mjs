/**
 * DataForSEO の API の呼び出し。認証情報はリポジトリの外に置く。
 *
 *   環境変数 DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD
 *   または ~/.config/webmarketing-reviewer/dataforseo.json の {"login": "...", "password": "..."}
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const API_ROOT = 'https://api.dataforseo.com';
const TIMEOUT_MS = 60_000;

/** 日本の Google。所在の符号は Google 広告の地域ターゲットの値 */
export const JAPAN = { location_code: 2392, language_code: 'ja' };

export const CREDENTIALS_FILE = join(homedir(), '.config', 'webmarketing-reviewer', 'dataforseo.json');

/**
 * @returns {{ login: string, password: string } | null}
 */
export function loadCredentials() {
  const { DATAFORSEO_LOGIN: login, DATAFORSEO_PASSWORD: password } = process.env;
  if (login && password) return { login, password };
  if (!existsSync(CREDENTIALS_FILE)) return null;
  const stored = JSON.parse(readFileSync(CREDENTIALS_FILE, 'utf8'));
  return typeof stored.login === 'string' && typeof stored.password === 'string' ? stored : null;
}

/**
 * @param {{ login: string, password: string }} credentials
 * @returns {Record<string, string>}
 */
function headers(credentials) {
  return {
    authorization: `Basic ${Buffer.from(`${credentials.login}:${credentials.password}`).toString('base64')}`,
    'content-type': 'application/json',
  };
}

/**
 * @param {Response} response
 * @returns {Promise<{ kind: 'ok', task: any, cost: number } | { kind: 'failed', reason: string, cost: number }>}
 */
async function readTask(response) {
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    return { kind: 'failed', reason: `HTTP ${response.status}${body?.status_message ? ` ${body.status_message}` : ''}`, cost: 0 };
  }
  const cost = typeof body.cost === 'number' ? body.cost : 0;
  if (body.status_code !== 20000) return { kind: 'failed', reason: `${body.status_code} ${body.status_message}`, cost };
  const task = body.tasks?.[0];
  if (!task) return { kind: 'failed', reason: `タスクが返らなかった（${body.status_code} ${body.status_message}、tasks_count ${body.tasks_count}）`, cost };
  return { kind: 'ok', task, cost };
}

/** 該当が無いという応答。失敗ではなく、空の結果として扱う */
const NO_RESULTS = 40102;

const UNVERIFIED_RETRIES = 4;
const UNVERIFIED_WAIT_MS = 3_000;

/**
 * タスクを 1 つ置く。アカウントの認証の直後、API が認証前の応答（40104、課金なし）を断続的に返すことがあるため、
 * その応答に限って間を置いて数回やり直す。
 * @param {{ login: string, password: string }} credentials
 * @param {string} endpoint
 * @param {object} task
 */
async function post(credentials, endpoint, task) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(`${API_ROOT}${endpoint}`, {
      method: 'POST',
      headers: headers(credentials),
      body: JSON.stringify([task]),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const read = await readTask(response);
    const unverified = read.kind === 'failed' && response.status === 403 && read.reason.includes('verify your account');
    if (!unverified || attempt >= UNVERIFIED_RETRIES) return read;
    await new Promise((resolve) => setTimeout(resolve, UNVERIFIED_WAIT_MS));
  }
}

/**
 * 1 つのタスクを即時（live）で実行する。
 * @param {{ login: string, password: string }} credentials
 * @param {string} endpoint 例: /v3/serp/google/organic/live/advanced
 * @param {object} task
 * @returns {Promise<{ kind: 'ok', result: any[], cost: number } | { kind: 'failed', reason: string, cost: number }>}
 */
export async function runTask(credentials, endpoint, task) {
  const read = await post(credentials, endpoint, task);
  if (read.kind !== 'ok') return read;
  if (read.task.status_code === NO_RESULTS) return { kind: 'ok', result: [], cost: read.cost };
  if (read.task.status_code !== 20000) {
    return { kind: 'failed', reason: `${read.task.status_code} ${read.task.status_message}`, cost: read.cost };
  }
  return { kind: 'ok', result: read.task.result ?? [], cost: read.cost };
}

const POLL_INTERVAL_MS = 10_000;

/**
 * 待ち行列（standard）でしか受け付けない API のタスクを置き、結果が出るまで待つ。
 * 上限まで待っても出なければ pending を返す（タスクの id を残し、後から取り直せるようにする）。
 * @param {{ login: string, password: string }} credentials
 * @param {string} postEndpoint 例: /v3/serp/google/ads_search/task_post
 * @param {string} getEndpoint 例: /v3/serp/google/ads_search/task_get/advanced
 * @param {object} task
 * @param {number} waitMs
 * @returns {Promise<{ kind: 'ok', result: any[], cost: number } | { kind: 'pending', taskId: string, cost: number } | { kind: 'failed', reason: string, cost: number }>}
 */
export async function runQueuedTask(credentials, postEndpoint, getEndpoint, task, waitMs) {
  const posted = await post(credentials, postEndpoint, task);
  if (posted.kind !== 'ok') return posted;
  if (posted.task.status_code !== 20100) {
    return { kind: 'failed', reason: `${posted.task.status_code} ${posted.task.status_message}`, cost: posted.cost };
  }
  const taskId = String(posted.task.id);
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    const got = await readTask(
      await fetch(`${API_ROOT}${getEndpoint}/${taskId}`, { headers: headers(credentials), signal: AbortSignal.timeout(TIMEOUT_MS) }),
    );
    if (got.kind !== 'ok') return { ...got, cost: posted.cost };
    if (got.task.status_code === 20000) return { kind: 'ok', result: got.task.result ?? [], cost: posted.cost };
    if (got.task.status_code === NO_RESULTS) return { kind: 'ok', result: [], cost: posted.cost };
    // 40601（処理中）・40602（待ち行列）は待ち続ける。それ以外は失敗
    if (![40601, 40602].includes(got.task.status_code)) {
      return { kind: 'failed', reason: `${got.task.status_code} ${got.task.status_message}`, cost: posted.cost };
    }
  }
  return { kind: 'pending', taskId, cost: posted.cost };
}
