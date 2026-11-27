#!/usr/bin/env node
/**
 * AI の段の返却を検証して ai.json として記録し、AI から来る人（channel: ai）の入口を書き込む。
 * 回答に名前が挙がったか・出典にこのサイトがあるかは、返却ではなく回答の記録から決める。robots.txt の締め出しは壁として足す。
 * 標準入力: AI の段のエージェントの返却テキストそのまま。
 * --skipped "<理由>" を渡すと、AI の段を行わなかったことを記録する（AI から来る人は仮の入口のまま）。
 * 合意（または確認を飛ばしたこと）が記録されていなければ受け付けない。AI の段を行わないと記録された実行では、--skipped だけを受け付ける。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseArgs, readStdinText, runSafely } from './lib/cli.mjs';
import { assignAiEntries, enrichAi, stageRefusal, validateAi, validateVisitors } from './lib/records.mjs';
import { extractJsonBlock } from './lib/response.mjs';
import { AI_FILE, PROFILE_FILE, ROBOTS_FILE, RUN_FILE, SEARCH_FILE, VISITORS_FILE, readRecord } from './lib/run-paths.mjs';

const args = parseArgs(process.argv.slice(2));

runSafely(() => {
  const runDir = String(args['run-dir'] ?? '');
  const siteUrl = String(args.url ?? '');
  const path = join(runDir, AI_FILE);
  const document = readRecord(runDir, VISITORS_FILE);
  if (document === null || document.agreement.status === 'pending') {
    return { kind: 'invalid', errors: ['前提と擬似訪問者の案について、使う人との合意が記録されていない（record-agreement.mjs）'] };
  }

  if (typeof args.skipped === 'string') {
    const skipped = { performed: false, skipReason: args.skipped, platforms: [], answers: [], barriers: [], strengths: [], visitorEntries: [], notes: [] };
    writeFileSync(path, `${JSON.stringify(skipped, null, 2)}\n`);
    return { kind: 'recorded-skip', reason: args.skipped };
  }

  const refusal = stageRefusal(document, 'ai');
  if (refusal !== null) return { kind: 'invalid', errors: [refusal] };
  const extracted = extractJsonBlock(readStdinText());
  if (extracted.kind !== 'ok') return { kind: 'invalid', errors: extracted.errors };
  const returned = /** @type {any} */ (extracted.value);
  const { repeats } = readRecord(runDir, RUN_FILE);
  const errors = validateAi(returned, { visitors: document.visitors, runDir, repeats });
  if (errors.length > 0) return { kind: 'invalid', errors };

  const profile = readRecord(runDir, PROFILE_FILE);
  const ai = enrichAi(returned, { visitors: document.visitors, profile, runDir, robots: readRecord(runDir, ROBOTS_FILE) });
  const entered = { ...document, visitors: assignAiEntries(document.visitors, ai) };
  const visitorErrors = validateVisitors(entered, { profile, search: readRecord(runDir, SEARCH_FILE), ai, siteUrl });
  if (visitorErrors.length > 0) return { kind: 'invalid', errors: visitorErrors.map((e) => `入口の書き込み: ${e}`) };

  writeFileSync(path, `${JSON.stringify(ai, null, 2)}\n`);
  writeFileSync(join(runDir, VISITORS_FILE), `${JSON.stringify(entered, null, 2)}\n`);
  const named = ai.answers.filter((/** @type {any} */ a) => !a.named);
  return {
    kind: 'recorded',
    aiPath: path,
    answers: ai.answers.length,
    mentionedInUnnamed: `${named.filter((/** @type {any} */ a) => a.mentioned).length}/${named.length}`,
    cited: ai.answers.filter((/** @type {any} */ a) => a.citedUrls.length > 0).length,
    barriers: ai.barriers.map((/** @type {any} */ b) => ({ id: b.id, factor: b.factor, effect: b.effect })),
    entries: entered.visitors.filter((/** @type {any} */ v) => v.channel === 'ai').map((/** @type {any} */ v) => ({ id: v.id, result: v.entry.result, url: v.entry.url })),
  };
});
