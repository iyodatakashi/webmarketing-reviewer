#!/usr/bin/env node
/**
 * 診断 1 回分の記録のディレクトリを確保し、以降の手順が使う所在を返す。
 * --baseline <前回の記録のディレクトリ> を渡すと、前回の前提と擬似訪問者を引き継ぐ。入口は仮の入口に戻し、その回に選び直す。
 * 引き継いだ設定も、歩く前に使う人と合意し直す。
 * 擬似訪問者は、それぞれ互いに独立に --repeats 回（既定 3 回）歩かせる。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findChrome } from './lib/browser.mjs';
import { parseArgs, resolveProjectDir, runSafely } from './lib/cli.mjs';
import { CREDENTIALS_FILE, loadCredentials } from './lib/dataforseo.mjs';
import { methodVersion } from './lib/method-version.mjs';
import {
  DIAGNOSIS_FILE,
  PAGES_DIR,
  PROFILE_FILE,
  RECORD_ROOT,
  RUN_FILE,
  SCREENS_DIR,
  SEARCH_FILE,
  VISITORS_FILE,
  WALKS_DIR,
  nextRunId,
  readRecord,
} from './lib/run-paths.mjs';

const PRODUCT_ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const DEFAULT_REPEATS = 3;

const args = parseArgs(process.argv.slice(2));

runSafely(() => {
  let url;
  try {
    url = new URL(String(args.url ?? ''));
  } catch {
    return { kind: 'aborted', reason: 'URL を解釈できない', missing: ['http または https で始まる公開ページの URL'] };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { kind: 'aborted', reason: 'http / https 以外の URL は診断できない', missing: ['公開ページの URL'] };
  }
  if (findChrome() === null) {
    return {
      kind: 'aborted',
      reason: 'ページを開くブラウザが見つからない',
      missing: ['Google Chrome（または Chromium / Edge）。別の場所にある場合は環境変数 WEBMARKETING_REVIEWER_CHROME に実行ファイルのパスを置く'],
    };
  }

  const repeats = args.repeats === undefined ? DEFAULT_REPEATS : Number(args.repeats);
  if (!Number.isInteger(repeats) || repeats < 1) return { kind: 'aborted', reason: '--repeats は 1 以上の整数', missing: [] };

  const baselineDir = typeof args.baseline === 'string' ? resolve(args.baseline) : null;
  const baseline = baselineDir === null ? null : readBaseline(baselineDir, url);
  if (baseline !== null && 'reason' in baseline) return { kind: 'aborted', reason: baseline.reason, missing: [] };

  const projectDir = resolveProjectDir(args);
  const runId = nextRunId(projectDir, url.hostname, new Date());
  const runDir = join(projectDir, RECORD_ROOT, url.hostname, runId);
  for (const dir of [PAGES_DIR, SCREENS_DIR, WALKS_DIR]) mkdirSync(join(runDir, dir), { recursive: true });

  const run = {
    methodVersion: methodVersion(PRODUCT_ROOT),
    repeats,
    baseline: baseline === null ? null : { runDir: baseline.runDir, methodVersion: baseline.run.methodVersion },
  };
  writeFileSync(join(runDir, RUN_FILE), `${JSON.stringify(run, null, 2)}\n`);
  if (baseline !== null) {
    writeFileSync(join(runDir, PROFILE_FILE), `${JSON.stringify(baseline.profile, null, 2)}\n`);
    const visitors = {
      agreement: { status: 'pending', note: '', searchStage: false, aiStage: false },
      visitors: baseline.visitors.visitors.map((/** @type {any} */ v) => ({ ...v, entry: v.provisionalEntry })),
    };
    writeFileSync(join(runDir, VISITORS_FILE), `${JSON.stringify(visitors, null, 2)}\n`);
  }

  return {
    kind: 'ready',
    url: url.toString(),
    host: url.hostname,
    runId,
    runDir,
    productRoot: PRODUCT_ROOT,
    knowledgeDir: join(PRODUCT_ROOT, 'knowledge'),
    visitCommand: `node "${join(PRODUCT_ROOT, 'scripts/visit.mjs')}" --run-dir "${runDir}" --url "<URL>"`,
    searchCommand: `node "${join(PRODUCT_ROOT, 'scripts/search.mjs')}" <サブコマンド> --run-dir "${runDir}" --site "${url.toString()}" <引数>`,
    searchAvailable: loadCredentials() !== null,
    searchCredentialsHint: `環境変数 DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD、または ${CREDENTIALS_FILE}`,
    profilePath: join(runDir, PROFILE_FILE),
    searchPath: join(runDir, SEARCH_FILE),
    visitorsPath: join(runDir, VISITORS_FILE),
    methodVersion: run.methodVersion,
    repeats,
    baseline:
      baseline === null
        ? null
        : {
            runDir: baseline.runDir,
            searchPath: join(baseline.runDir, SEARCH_FILE),
            searchPerformed: baseline.search.performed,
            sameMethod: baseline.run.methodVersion === run.methodVersion,
          },
  };
});

/**
 * 引き継げる前回の診断か。統合まで終えた、同じホストの診断に限る。
 * @param {string} runDir
 * @param {URL} url
 */
function readBaseline(runDir, url) {
  const diagnosis = readRecord(runDir, DIAGNOSIS_FILE);
  if (diagnosis === null) return { reason: `前回の診断の記録（${DIAGNOSIS_FILE}）が無い: ${runDir}` };
  if (new URL(diagnosis.url).hostname !== url.hostname) {
    return { reason: `前回の診断は別のホスト（${new URL(diagnosis.url).hostname}）のもの` };
  }
  return {
    runDir,
    run: readRecord(runDir, RUN_FILE),
    profile: readRecord(runDir, PROFILE_FILE),
    visitors: readRecord(runDir, VISITORS_FILE),
    search: readRecord(runDir, SEARCH_FILE),
  };
}
