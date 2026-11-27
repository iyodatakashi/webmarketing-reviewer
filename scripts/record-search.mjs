#!/usr/bin/env node
/**
 * 検索の段の返却を検証して search.json として記録し、選ばれた検索結果から擬似訪問者の入口を書き込む。
 * 標準入力: 検索の段のエージェントの返却テキストそのまま。
 * --skipped "<理由>" を渡すと、検索の段を行わなかったことを記録する（入口は仮の入口のまま）。
 * どちらも、前提と擬似訪問者の案について合意（または確認を飛ばしたこと）が記録されていなければ受け付けない。
 * 検索の段を行わないと記録された実行では、--skipped だけを受け付ける。
 * 前回の診断を引き継いだ実行では、前回と同じ検索語だけを受け付ける。入口は、その回の検索結果から選び直す。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseArgs, readStdinText, runSafely } from './lib/cli.mjs';
import { readLedger } from './lib/ledger.mjs';
import { assignEntries, stageRefusal, validateSearch, validateVisitors } from './lib/records.mjs';
import { extractJsonBlock } from './lib/response.mjs';
import { PROFILE_FILE, RUN_FILE, SEARCH_FILE, VISITORS_FILE, readRecord } from './lib/run-paths.mjs';

const args = parseArgs(process.argv.slice(2));

runSafely(() => {
  const runDir = String(args['run-dir'] ?? '');
  const siteUrl = String(args.url ?? '');
  const path = join(runDir, SEARCH_FILE);
  const document = readRecord(runDir, VISITORS_FILE);
  if (document === null || document.agreement.status === 'pending') {
    return { kind: 'invalid', errors: ['前提と擬似訪問者の案について、使う人との合意が記録されていない（record-agreement.mjs）'] };
  }

  if (typeof args.skipped === 'string') {
    const skipped = {
      performed: false,
      skipReason: args.skipped,
      dataSources: [],
      keywords: [],
      barriers: [],
      strengths: [],
      visitorEntries: [],
      notes: [],
    };
    writeFileSync(path, `${JSON.stringify(skipped, null, 2)}\n`);
    return { kind: 'recorded-skip', reason: args.skipped };
  }

  const refusal = stageRefusal(document, 'search');
  if (refusal !== null) return { kind: 'invalid', errors: [refusal] };
  const extracted = extractJsonBlock(readStdinText());
  if (extracted.kind !== 'ok') return { kind: 'invalid', errors: extracted.errors };
  const search = /** @type {any} */ (extracted.value);
  const profile = readRecord(runDir, PROFILE_FILE);
  const { baseline } = readRecord(runDir, RUN_FILE);
  const baselineSearch = baseline === null ? null : readRecord(baseline.runDir, SEARCH_FILE);
  const errors = validateSearch(search, { profile, visitors: document.visitors, runDir, baselineSearch });
  if (errors.length > 0) return { kind: 'invalid', errors };

  const entered = { ...document, visitors: assignEntries(document.visitors, search) };
  const visitorErrors = validateVisitors(entered, { profile, search, ai: null, siteUrl });
  if (visitorErrors.length > 0) return { kind: 'invalid', errors: visitorErrors.map((e) => `入口の書き込み: ${e}`) };

  writeFileSync(path, `${JSON.stringify(search, null, 2)}\n`);
  writeFileSync(join(runDir, VISITORS_FILE), `${JSON.stringify(entered, null, 2)}\n`);
  return {
    kind: 'recorded',
    searchPath: path,
    apiCostUsd: readLedger(runDir).costUsd,
    keywords: search.keywords.map((/** @type {any} */ k) => ({
      id: k.id,
      keyword: k.keyword,
      volume: k.volume,
      organic: k.site.organic?.rank ?? null,
      paid: k.site.paid !== null,
    })),
    barriers: search.barriers.map((/** @type {any} */ b) => ({ id: b.id, keywordId: b.keywordId, factor: b.factor, effect: b.effect })),
    entries: entered.visitors.map((/** @type {any} */ v) => ({ id: v.id, keyword: v.entry.keyword, result: v.entry.result, url: v.entry.url })),
  };
});
