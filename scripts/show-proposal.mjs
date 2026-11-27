#!/usr/bin/env node
/**
 * 使う人に示す設定の案（Markdown）を出す。--search-planned / --ai-planned を渡すと、合意の後にその段に進むことを添える。
 */
import { parseArgs, runSafely } from './lib/cli.mjs';
import { renderProposal } from './lib/proposal.mjs';
import { PROFILE_FILE, RUN_FILE, VISITORS_FILE, readRecord } from './lib/run-paths.mjs';

const args = parseArgs(process.argv.slice(2));

runSafely(() => {
  const runDir = String(args['run-dir'] ?? '');
  const profile = readRecord(runDir, PROFILE_FILE);
  const document = readRecord(runDir, VISITORS_FILE);
  if (profile === null || document === null) return { kind: 'invalid', errors: ['前提か擬似訪問者の案が記録されていない'] };
  const { baseline } = readRecord(runDir, RUN_FILE);
  return {
    kind: 'proposal',
    markdown: renderProposal({
      profile,
      visitors: document.visitors,
      planned: { search: args['search-planned'] === true, ai: args['ai-planned'] === true },
      baseline,
    }),
  };
});
