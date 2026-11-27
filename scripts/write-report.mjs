#!/usr/bin/env node
/**
 * 統合の判断（問題のまとまりと解決案）を検証し、ファネルの段階ごとの点を計算して、diagnosis.json と report.md を書く。
 * 前回の診断を引き継いだ診断では、前回との比較（段階ごとの点の差と、壁の解消・新規・継続）も書く。
 * 標準入力: 統合の判断の JSON（schema/synthesis.schema.json）。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseArgs, readStdinJson, runSafely } from './lib/cli.mjs';
import { readLedger } from './lib/ledger.mjs';
import { collectBarriers, mentionsBrand, rankWalls, validateSynthesis } from './lib/records.mjs';
import { renderReport } from './lib/report.mjs';
import { compareDiagnoses, scoreStages } from './lib/score.mjs';
import {
  AI_FILE,
  DIAGNOSIS_FILE,
  PAGES_DIR,
  PROFILE_FILE,
  REPORT_FILE,
  ROBOTS_FILE,
  RUN_FILE,
  SEARCH_FILE,
  VISITORS_FILE,
  WALKS_DIR,
  listPageIds,
  readRecord,
  walkFileName,
} from './lib/run-paths.mjs';

const args = parseArgs(process.argv.slice(2));

runSafely(() => {
  const runDir = String(args['run-dir'] ?? '');
  const url = String(args.url ?? '');
  const profile = readRecord(runDir, PROFILE_FILE);
  const search = readRecord(runDir, SEARCH_FILE);
  const { visitors, agreement } = readRecord(runDir, VISITORS_FILE);
  const run = readRecord(runDir, RUN_FILE);
  if (search === null) return { kind: 'invalid', errors: ['検索の段の記録が無い（行わなかったなら record-search.mjs --skipped で記録する）'] };
  const ai = readRecord(runDir, AI_FILE);
  if (ai === null) return { kind: 'invalid', errors: ['AI の段の記録が無い（行わなかったなら record-ai.mjs --skipped で記録する）'] };
  // 検索語ごとの Google の AI による概要。名前を含む検索語（指名の検索）は、名前が挙がるかの数に入れない
  const aiOverviews = search.keywords.flatMap((/** @type {any} */ k) => {
    const serp = k.serpFile === null ? null : JSON.parse(readFileSync(join(runDir, k.serpFile), 'utf8'));
    if (!serp?.aiOverview) return [];
    return [{
      keywordId: k.id,
      keyword: k.keyword,
      named: mentionsBrand(k.keyword, profile.brandNames),
      mentioned: mentionsBrand(serp.aiOverview.text, profile.brandNames),
      siteCited: serp.aiOverview.siteCited,
      references: serp.aiOverview.references.length,
    }];
  });

  /** @type {string[]} */
  const expected = visitors.flatMap((/** @type {any} */ v) =>
    Array.from({ length: run.repeats }, (_, i) => walkFileName(v.id, i + 1)),
  );
  const missing = expected.filter((name) => !existsSync(join(runDir, WALKS_DIR, name)));
  if (missing.length > 0) {
    return { kind: 'invalid', errors: [`道のりの記録が無い: ${missing.join(', ')}（失敗なら record-walk.mjs --failed で記録する）`] };
  }
  /** @type {any[]} */
  const walks = expected.map((name) => JSON.parse(readFileSync(join(runDir, WALKS_DIR, name), 'utf8')));
  const succeeded = walks.filter((walk) => !walk.failed);
  if (succeeded.length === 0) return { kind: 'aborted', reason: 'どの擬似訪問者の道のりも得られなかった' };

  const barriers = collectBarriers({ walks: succeeded, search, ai });
  const synthesis = readStdinJson();
  const errors = validateSynthesis(synthesis, { barriers });
  if (errors.length > 0) return { kind: 'invalid', errors };

  const pages = Object.fromEntries(
    listPageIds(runDir).map((id) => {
      const page = JSON.parse(readFileSync(join(runDir, PAGES_DIR, `${id}.json`), 'utf8'));
      return [id, { title: page.title, finalUrl: page.finalUrl, status: page.status }];
    }),
  );
  const measured = {
    url,
    host: new URL(url).hostname,
    executedAt: new Date().toISOString(),
    run,
    searchApiCostUsd: readLedger(runDir).costUsd,
    profile,
    search,
    ai,
    aiOverviews,
    robots: readRecord(runDir, ROBOTS_FILE),
    agreement,
    visitors,
    pages,
    walks,
    walls: rankWalls(synthesis, { barriers }),
    synthesis,
    scores: scoreStages({ search, ai, aiOverviews, visitors, walks: succeeded, repeats: run.repeats }),
  };
  const diagnosis = {
    ...measured,
    comparison:
      run.baseline === null ? null : compareDiagnoses({ previous: readRecord(run.baseline.runDir, DIAGNOSIS_FILE), current: measured }),
  };
  writeFileSync(join(runDir, DIAGNOSIS_FILE), `${JSON.stringify(diagnosis, null, 2)}\n`);
  writeFileSync(join(runDir, REPORT_FILE), renderReport(diagnosis));
  return {
    kind: 'written',
    reportPath: join(runDir, REPORT_FILE),
    diagnosisPath: join(runDir, DIAGNOSIS_FILE),
    searchApiCostUsd: diagnosis.searchApiCostUsd,
    walls: diagnosis.walls.map((/** @type {any} */ w) => ({
      id: w.id,
      title: w.title,
      dropOff: w.dropOff,
      visitors: w.visitorIds.length,
      keywords: w.keywordIds.length,
    })),
    scores: diagnosis.scores.map((/** @type {any} */ s) => ({ id: s.id, score: s.score, band: s.band, reached: s.reached })),
    failedWalks: walks.filter((walk) => walk.failed).map((walk) => `${walk.visitorId}-${walk.repeat}`),
  };
});
