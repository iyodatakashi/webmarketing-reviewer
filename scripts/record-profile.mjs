#!/usr/bin/env node
/**
 * 前段の返却を検証し、サイトの前提（profile.json）として記録する。
 * 標準入力: 前段のエージェントの返却テキストそのまま。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseArgs, readStdinText, runSafely } from './lib/cli.mjs';
import { validateProfile } from './lib/records.mjs';
import { extractJsonBlock } from './lib/response.mjs';
import { PROFILE_FILE, listPageIds } from './lib/run-paths.mjs';

const args = parseArgs(process.argv.slice(2));

runSafely(() => {
  const runDir = String(args['run-dir'] ?? '');
  const siteUrl = String(args.url ?? '');
  const extracted = extractJsonBlock(readStdinText());
  if (extracted.kind !== 'ok') return { kind: 'invalid', errors: extracted.errors };
  const profile = /** @type {any} */ (extracted.value);
  const errors = validateProfile(profile, { pageIds: listPageIds(runDir), siteUrl });
  if (errors.length > 0) return { kind: 'invalid', errors };

  const profilePath = join(runDir, PROFILE_FILE);
  writeFileSync(profilePath, `${JSON.stringify(profile, null, 2)}\n`);
  return {
    kind: 'recorded',
    profilePath,
    siteSummary: profile.siteSummary,
    audiences: profile.audiences.map((/** @type {any} */ a) => ({ id: a.id, priority: a.priority, segment: a.segment })),
    conversionGoals: profile.conversionGoals.map((/** @type {any} */ g) => ({ id: g.id, kind: g.kind, label: g.label })),
  };
});
