/**
 * ヘッドレスの Chrome を DevTools Protocol で操作する。依存パッケージを持たない方針のため、
 * Node 組み込みの WebSocket で直接話す。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATE_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

const STARTUP_TIMEOUT_MS = 20_000;
const COMMAND_TIMEOUT_MS = 60_000;

/**
 * 使うブラウザの実行ファイル。環境変数 WEBMARKETING_REVIEWER_CHROME が最優先。
 * @returns {string | null}
 */
export function findChrome() {
  const declared = process.env.WEBMARKETING_REVIEWER_CHROME;
  if (declared) return existsSync(declared) ? declared : null;
  return CANDIDATE_PATHS.find((path) => existsSync(path)) ?? null;
}

/**
 * @typedef {object} Browser
 * @property {(method: string, params?: object, sessionId?: string) => Promise<any>} send
 * @property {(method: string, sessionId: string, timeoutMs: number) => Promise<boolean>} waitFor 指定の事象を待つ。上限を超えたら false
 * @property {string} version
 * @property {string} userAgent
 * @property {() => Promise<void>} close
 */

/**
 * @param {string} executable
 * @returns {Promise<Browser>}
 */
export async function launchBrowser(executable) {
  const profileDir = mkdtempSync(join(tmpdir(), 'webmarketing-reviewer-'));
  const child = spawn(
    executable,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--mute-audio',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  const endpoint = await new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error('ブラウザが起動しなかった')), STARTUP_TIMEOUT_MS);
    child.stderr.on('data', (chunk) => {
      buffer += String(chunk);
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(buffer);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`ブラウザが終了した（${code}）`));
    });
  });

  const socket = new WebSocket(String(endpoint));
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('DevTools に接続できなかった')), { once: true });
  });

  let nextId = 1;
  /** @type {Map<number, { resolve: (value: any) => void, reject: (error: Error) => void }>} */
  const pending = new Map();
  /** @type {Set<(message: any) => void>} */
  const listeners = new Set();

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (typeof message.id === 'number') {
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(`${message.error.message}`));
      else waiter.resolve(message.result);
      return;
    }
    for (const listener of listeners) listener(message);
  });

  /** @type {Browser['send']} */
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextId;
      nextId += 1;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} が応答しなかった`));
      }, COMMAND_TIMEOUT_MS);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      socket.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });

  /** @type {Browser['waitFor']} */
  const waitFor = (method, sessionId, timeoutMs) =>
    new Promise((resolve) => {
      const listener = (/** @type {any} */ message) => {
        if (message.method === method && message.sessionId === sessionId) settle(true);
      };
      const timer = setTimeout(() => settle(false), timeoutMs);
      const settle = (/** @type {boolean} */ value) => {
        clearTimeout(timer);
        listeners.delete(listener);
        resolve(value);
      };
      listeners.add(listener);
    });

  const version = await send('Browser.getVersion');

  return {
    send,
    waitFor,
    version: version.product,
    // 自動操作であることを示す HeadlessChrome の表記だけで応答を変えるサイトがあるため、通常の表記に揃える
    userAgent: String(version.userAgent).replace('HeadlessChrome', 'Chrome'),
    close: async () => {
      try {
        await send('Browser.close');
      } catch {
        child.kill();
      }
      socket.close();
      await new Promise((resolve) => {
        if (child.exitCode !== null) resolve(undefined);
        else child.on('exit', resolve);
      });
      rmSync(profileDir, { recursive: true, force: true });
    },
  };
}
