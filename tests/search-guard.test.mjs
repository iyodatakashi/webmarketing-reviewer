import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SITE_URL, makeRunDir, makeVisitors } from './fixtures.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const node = (/** @type {string} */ script, /** @type {string[]} */ args, /** @type {Record<string, string>} */ env = {}) =>
  JSON.parse(spawnSync(process.execPath, [join(root, 'scripts', script), ...args], { encoding: 'utf8', input: '', env: { ...process.env, ...env } }).stdout);

test('検索なしと記録した実行では、search.mjs は認証情報があっても API を呼ばずに断る', () => {
  const runDir = makeRunDir();
  const document = makeVisitors();
  writeFileSync(join(runDir, 'visitors.json'), JSON.stringify(document));
  const recorded = node('record-agreement.mjs', ['--run-dir', runDir, '--skipped', '試しの実行', '--no-search', '--no-ai']);
  assert.equal(recorded.agreement.searchStage, false);

  const result = node('search.mjs', ['serp', '--run-dir', runDir, '--site', SITE_URL, '--keyword', '勤怠'], {
    DATAFORSEO_LOGIN: 'dummy',
    DATAFORSEO_PASSWORD: 'dummy',
  });
  assert.equal(result.kind, 'refused');
  assert.deepEqual(JSON.parse(readFileSync(join(runDir, 'search', 'serp-1.json'), 'utf8')), {});

  const refusedRecord = node('record-search.mjs', ['--run-dir', runDir, '--url', SITE_URL]);
  assert.equal(refusedRecord.kind, 'invalid');
  assert.equal(node('record-search.mjs', ['--run-dir', runDir, '--url', SITE_URL, '--skipped', '検索なしの指定']).kind, 'recorded-skip');
});

test('合意の記録には、検索の段と AI の段のそれぞれを行うかを、どちらか一方で渡す', () => {
  const runDir = makeRunDir();
  writeFileSync(join(runDir, 'visitors.json'), JSON.stringify(makeVisitors()));
  assert.equal(node('record-agreement.mjs', ['--run-dir', runDir, '--agreed', '合意']).kind, 'invalid');
  assert.equal(node('record-agreement.mjs', ['--run-dir', runDir, '--agreed', '合意', '--search', '--no-search', '--ai']).kind, 'invalid');
  assert.equal(node('record-agreement.mjs', ['--run-dir', runDir, '--agreed', '合意', '--search']).kind, 'invalid');
  const recorded = node('record-agreement.mjs', ['--run-dir', runDir, '--agreed', '合意', '--search', '--no-ai']).agreement;
  assert.deepEqual([recorded.searchStage, recorded.aiStage], [true, false]);
});
