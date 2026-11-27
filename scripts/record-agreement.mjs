#!/usr/bin/env node
/**
 * 前提と擬似訪問者の案について、使う人と合意したこと（--agreed）、または確認を飛ばしたこと（--skipped）を記録する。
 * あわせて、この実行で検索の段を行うか（--search / --no-search）と、AI の段を行うか（--ai / --no-ai）を記録する。
 * 行わないと記録した段では、search.mjs はその段の API を呼ばず、記録のスクリプトはその段の結果を受け付けない。
 * 合意が記録されるまで、検索の段と歩行に進めない。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseArgs, runSafely } from './lib/cli.mjs';
import { VISITORS_FILE, readRecord } from './lib/run-paths.mjs';

const args = parseArgs(process.argv.slice(2));

runSafely(() => {
  const runDir = String(args['run-dir'] ?? '');
  const document = readRecord(runDir, VISITORS_FILE);
  if (document === null) return { kind: 'invalid', errors: ['擬似訪問者の案が記録されていない'] };
  const agreement =
    typeof args.agreed === 'string'
      ? { status: 'agreed', note: args.agreed }
      : typeof args.skipped === 'string'
        ? { status: 'skipped', note: args.skipped }
        : null;
  if (agreement === null) return { kind: 'invalid', errors: ['--agreed "<合意の要点>" か --skipped "<理由>" を渡す'] };
  if (Boolean(args.search) === Boolean(args['no-search'])) {
    return { kind: 'invalid', errors: ['--search（検索の段を行う）か --no-search（行わない）のどちらか一方を渡す'] };
  }
  if (Boolean(args.ai) === Boolean(args['no-ai'])) {
    return { kind: 'invalid', errors: ['--ai（AI の段を行う）か --no-ai（行わない）のどちらか一方を渡す'] };
  }
  const recorded = { ...agreement, searchStage: args.search === true, aiStage: args.ai === true };
  writeFileSync(join(runDir, VISITORS_FILE), `${JSON.stringify({ ...document, agreement: recorded }, null, 2)}\n`);
  return { kind: 'recorded', agreement: recorded };
});
