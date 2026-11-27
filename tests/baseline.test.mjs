import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findChrome } from '../scripts/lib/browser.mjs';
import { methodVersion } from '../scripts/lib/method-version.mjs';
import { SITE_URL, makeProfile, makeRunDir, makeSearch, makeVisitors } from './fixtures.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('手法の版は、製品のファイルの中身から決まる', () => {
  assert.match(methodVersion(root), /^[0-9a-f]{12}$/);
  assert.equal(methodVersion(root), methodVersion(root));
});

test('前回の診断を指定すると、前提と擬似訪問者を引き継ぎ、入口は仮の入口に戻し、合意はやり直す', { skip: findChrome() === null }, () => {
  const baselineDir = makeRunDir();
  const write = (/** @type {string} */ file, /** @type {unknown} */ value) => writeFileSync(join(baselineDir, file), JSON.stringify(value));
  write('diagnosis.json', { url: SITE_URL });
  write('run.json', { methodVersion: 'abc', baseline: null });
  write('profile.json', makeProfile());
  write('visitors.json', makeVisitors());
  write('search.json', makeSearch());

  const project = mkdtempSync(join(tmpdir(), 'wmr-project-'));
  const run = (/** @type {string[]} */ args) =>
    JSON.parse(spawnSync(process.execPath, [join(root, 'scripts/prepare.mjs'), '--url', SITE_URL, '--project', project, ...args], { encoding: 'utf8' }).stdout);

  const ready = run(['--baseline', baselineDir]);
  assert.equal(ready.kind, 'ready');
  assert.deepEqual(ready.baseline, { runDir: baselineDir, searchPath: join(baselineDir, 'search.json'), searchPerformed: true, sameMethod: false });
  const carried = JSON.parse(readFileSync(join(ready.runDir, 'visitors.json'), 'utf8'));
  assert.deepEqual(carried.agreement, { status: 'pending', note: '', searchStage: false, aiStage: false });
  assert.deepEqual(carried.visitors, makeVisitors().visitors.map((v) => ({ ...v, entry: v.provisionalEntry })));
  assert.deepEqual(JSON.parse(readFileSync(join(ready.runDir, 'run.json'), 'utf8')).baseline, { runDir: baselineDir, methodVersion: 'abc' });

  write('diagnosis.json', { url: 'https://other.example.jp/' });
  assert.equal(run(['--baseline', baselineDir]).kind, 'aborted');
  assert.equal(JSON.parse(readFileSync(join(run([]).runDir, 'run.json'), 'utf8')).baseline, null);
});
