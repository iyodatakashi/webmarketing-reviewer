import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LIMITS, cacheKey, readCached, readLedger, recordCall, withinLimit } from '../scripts/lib/ledger.mjs';

test('同じ問い合わせは同じ鍵になり、記録したものを読み返せる', () => {
  const runDir = mkdtempSync(join(tmpdir(), 'wmr-ledger-'));
  const key = cacheKey('serp', { keyword: 'a', device: 'desktop' });
  assert.equal(key, cacheKey('serp', { keyword: 'a', device: 'desktop' }));
  assert.notEqual(key, cacheKey('serp', { keyword: 'a', device: 'mobile' }));
  assert.equal(readCached(runDir, key), null);
  recordCall(runDir, 'serp', key, { keyword: 'a' }, 0.002);
  assert.deepEqual(readCached(runDir, key), { keyword: 'a' });
});

test('帳簿は回数と費用を積み、上限に達したら呼べない', () => {
  const runDir = mkdtempSync(join(tmpdir(), 'wmr-ledger-'));
  for (let i = 0; i < LIMITS.ranked; i += 1) {
    assert.equal(withinLimit(readLedger(runDir), 'ranked'), true);
    recordCall(runDir, 'ranked', cacheKey('ranked', { i }), {}, 0.0125);
  }
  assert.equal(withinLimit(readLedger(runDir), 'ranked'), false);
  assert.equal(readLedger(runDir).costUsd, 0.0125 * LIMITS.ranked);
});
