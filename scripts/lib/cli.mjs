import { readFileSync } from 'node:fs';

/**
 * @param {readonly string[]} argv
 * @returns {Record<string, string | boolean>}
 */
export function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      result[key] = true;
    } else {
      result[key] = next;
      index += 1;
    }
  }
  return result;
}

/**
 * 診断を起動したプロジェクトのルート。記録はこの下に書く。
 * @param {Record<string, string | boolean>} args
 * @returns {string}
 */
export function resolveProjectDir(args) {
  if (typeof args.project === 'string') return args.project;
  return process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
}

/**
 * @returns {string}
 */
export function readStdinText() {
  return readFileSync(0, 'utf8');
}

/**
 * @returns {any}
 */
export function readStdinJson() {
  const text = readStdinText();
  if (text.trim().length === 0) return {};
  return JSON.parse(text);
}

/**
 * @param {unknown} value
 * @returns {void}
 */
export function emit(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

/**
 * 想定外の失敗も標準出力に畳んで返し、終了コードは 0 とする。
 * 呼び出し元（スキル）は kind を見て次へ進むかを決める。
 * @param {() => unknown} body
 * @returns {void}
 */
export function runSafely(body) {
  try {
    emit(body());
  } catch (error) {
    emit({ kind: 'not-executed', reason: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * @param {() => Promise<unknown>} body
 * @returns {Promise<void>}
 */
export async function runSafelyAsync(body) {
  try {
    emit(await body());
  } catch (error) {
    emit({ kind: 'not-executed', reason: error instanceof Error ? error.message : String(error) });
  }
}
