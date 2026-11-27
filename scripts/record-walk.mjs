#!/usr/bin/env node
/**
 * 歩く主体の返却を検証し、擬似訪問者 1 人の 1 本の道のり（walks/<visitorId>-<repeat>.json）として記録する。
 * 同じ擬似訪問者を互いに独立に繰り返し歩かせるため、--repeat に何本目かを渡す（1 から run.json の repeats まで）。
 * 記録では、壁の識別子に何本目かを入れる（v1-b1 → v1-r2-b1）。歩く主体は何本目かを知らない。
 * 標準入力: 歩く主体の返却テキストそのまま。
 * --failed "<理由>" を渡すと、道のりを得られなかったことを記録する（統合はその道のりを除いて行う）。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseArgs, readStdinText, runSafely } from './lib/cli.mjs';
import { validateWalk } from './lib/records.mjs';
import { extractJsonBlock } from './lib/response.mjs';
import { RUN_FILE, VISITORS_FILE, WALKS_DIR, listPageIds, readRecord, walkFileName } from './lib/run-paths.mjs';

const args = parseArgs(process.argv.slice(2));

runSafely(() => {
  const runDir = String(args['run-dir'] ?? '');
  const visitorId = String(args.visitor ?? '');
  const repeat = Number(args.repeat);
  const { repeats } = readRecord(runDir, RUN_FILE);
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > repeats) {
    return { kind: 'invalid', errors: [`--repeat は 1〜${repeats} の整数`] };
  }
  const path = join(runDir, WALKS_DIR, walkFileName(visitorId, repeat));

  if (typeof args.failed === 'string') {
    writeFileSync(path, `${JSON.stringify({ visitorId, repeat, failed: args.failed }, null, 2)}\n`);
    return { kind: 'recorded-failure', visitorId, repeat };
  }

  const { visitors } = readRecord(runDir, VISITORS_FILE);
  const extracted = extractJsonBlock(readStdinText());
  if (extracted.kind !== 'ok') return { kind: 'invalid', errors: extracted.errors };
  const walk = /** @type {any} */ (extracted.value);
  const errors = validateWalk(walk, { visitors, pageIds: listPageIds(runDir), runDir, visitorId });
  if (errors.length > 0) return { kind: 'invalid', errors };

  const recorded = {
    ...walk,
    repeat,
    barriers: walk.barriers.map((/** @type {any} */ b) => ({ ...b, id: b.id.replace(`${visitorId}-b`, `${visitorId}-r${repeat}-b`) })),
  };
  writeFileSync(path, `${JSON.stringify(recorded, null, 2)}\n`);
  return {
    kind: 'recorded',
    visitorId,
    repeat,
    outcomes: walk.sessions.map((/** @type {any} */ s) => ({ session: s.session, result: s.outcome.result, pages: s.steps.length })),
    barriers: recorded.barriers.map((/** @type {any} */ b) => ({ id: b.id, factor: b.factor, effect: b.effect, pageId: b.pageId })),
  };
});
