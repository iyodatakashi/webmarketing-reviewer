#!/usr/bin/env node
/**
 * 1 つのページを開き、記録（pages/<id>.json）・要約（pages/<id>.md）・画面（screens/）を書く。
 * 外部への通信を行う唯一の経路である。同じ診断の中で取得済みのページは、取得し直さずに所在を返す。
 * --robots を渡すと、ページの代わりにそのサイトの robots.txt を取得し、AI のクローラーの許可を robots.json に書く。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { findChrome, launchBrowser } from './lib/browser.mjs';
import { VIEWPORTS, capturePage, userAgentFor } from './lib/capture.mjs';
import { parseArgs, runSafelyAsync } from './lib/cli.mjs';
import { buildPageRecord, renderPageDigest } from './lib/page-facts.mjs';
import { assessAiCrawlers } from './lib/robots.mjs';
import { PAGES_DIR, ROBOTS_FILE, SCREENS_DIR, pageIdFor } from './lib/run-paths.mjs';

const args = parseArgs(process.argv.slice(2));

/**
 * @param {any} record
 * @param {string} runDir
 * @param {'visited' | 'cached'} kind
 */
function summary(record, runDir, kind) {
  return {
    kind,
    pageId: record.id,
    finalUrl: record.finalUrl,
    status: record.status,
    title: record.title,
    digest: join(runDir, PAGES_DIR, `${record.id}.md`),
    facts: join(runDir, PAGES_DIR, `${record.id}.json`),
    screenshots: {
      desktop: record.desktop.screenshots.map((/** @type {string} */ path) => join(runDir, path)),
      mobile: (record.mobile?.screenshots ?? []).map((/** @type {string} */ path) => join(runDir, path)),
    },
  };
}

await runSafelyAsync(async () => {
  const runDir = String(args['run-dir'] ?? '');
  const url = String(args.url ?? '');
  if (runDir.length === 0 || !/^https?:\/\//.test(url)) {
    return { kind: 'aborted', reason: '引数が足りない', missing: ['--run-dir', '--url（http / https）'] };
  }

  if (args.robots === true) {
    const robotsUrl = new URL('/robots.txt', url).toString();
    const response = await fetch(robotsUrl, { redirect: 'follow' });
    const fetched = { status: response.status, text: response.ok ? await response.text() : '' };
    const record = { url: robotsUrl, status: fetched.status, fetchedAt: new Date().toISOString(), crawlers: assessAiCrawlers(fetched) };
    writeFileSync(join(runDir, ROBOTS_FILE), `${JSON.stringify(record, null, 2)}\n`);
    return { kind: 'robots', ...record };
  }

  const id = pageIdFor(url);
  const factsPath = join(runDir, PAGES_DIR, `${id}.json`);
  if (existsSync(factsPath)) return summary(JSON.parse(readFileSync(factsPath, 'utf8')), runDir, 'cached');

  const executable = findChrome();
  if (executable === null) return { kind: 'aborted', reason: 'ページを開くブラウザが見つからない', missing: ['Google Chrome'] };

  const browser = await launchBrowser(executable);
  try {
    const [desktop, mobile] = await Promise.all(
      VIEWPORTS.map((viewport) =>
        capturePage({
          browser,
          url,
          viewport,
          userAgent: userAgentFor(browser.userAgent, viewport),
          runDir,
          fileBase: `${SCREENS_DIR}/${id}-${viewport.name}`,
        }),
      ),
    );
    if (desktop.kind !== 'captured') return { kind: 'unreachable', url, reason: desktop.reason };

    const record = buildPageRecord({ id, requestedUrl: url, capturedAt: new Date().toISOString(), desktop, mobile });
    writeFileSync(factsPath, `${JSON.stringify(record, null, 2)}\n`);
    writeFileSync(join(runDir, PAGES_DIR, `${id}.md`), renderPageDigest(record));
    return summary(record, runDir, 'visited');
  } finally {
    await browser.close();
  }
});
