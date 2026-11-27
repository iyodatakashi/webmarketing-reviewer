#!/usr/bin/env node
/**
 * 擬似訪問者の案を検証し、visitors.json として記録する。案は、使う人と合意するまで pending のまま置き、検索の段も許さない。
 * 組み立ての段が決めた仮の入口を provisionalEntry に残す。検索の段は entry だけを書き換え、前回を引き継いだ診断は provisionalEntry から入口を選び直す。
 * 標準入力: 組み立てのエージェントの返却テキストそのまま。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseArgs, readStdinText, runSafely } from './lib/cli.mjs';
import { validateVisitors } from './lib/records.mjs';
import { extractJsonBlock } from './lib/response.mjs';
import { PROFILE_FILE, VISITORS_FILE, readRecord } from './lib/run-paths.mjs';

const args = parseArgs(process.argv.slice(2));

runSafely(() => {
  const runDir = String(args['run-dir'] ?? '');
  const siteUrl = String(args.url ?? '');
  const extracted = extractJsonBlock(readStdinText());
  if (extracted.kind !== 'ok') return { kind: 'invalid', errors: extracted.errors };
  const draft = /** @type {any} */ (extracted.value);
  const document = {
    agreement: { status: 'pending', note: '', searchStage: false, aiStage: false },
    visitors: draft.visitors.map((/** @type {any} */ v) => ({ ...v, provisionalEntry: v.entry })),
  };
  // 案の段階では検索の段の結果が無いため、入口はすべて仮の入口（検索結果を経ない）でなければ通らない
  const errors = validateVisitors(document, { profile: readRecord(runDir, PROFILE_FILE), search: null, ai: null, siteUrl });
  if (errors.length > 0) return { kind: 'invalid', errors };

  const path = join(runDir, VISITORS_FILE);
  writeFileSync(path, `${JSON.stringify(document, null, 2)}\n`);
  return { kind: 'recorded', visitorsPath: path, visitors: document.visitors.map((/** @type {any} */ v) => ({ id: v.id, label: v.label })) };
});
