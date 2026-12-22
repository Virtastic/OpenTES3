// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1548: ?cacheexpiry=N writes [Cells] cache expiry delay for a page-only A/B; no query = no line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const pageUrl = new URL('../../play/index.html', import.meta.url);
const src = existsSync(pageUrl) ? readFileSync(pageUrl, 'utf8') : '';
const opts = src ? {} : { skip: 'play/ is not part of the server image' };

function line(): (s: string) => string {
  const m = /function omwCacheExpiryLine\(search\)\{[\s\S]*?\n\}\n/.exec(src);
  assert.ok(m, 'omwCacheExpiryLine is defined');
  return new Function(m![0] + '; return omwCacheExpiryLine;')() as (s: string) => string;
}

test('?cacheexpiry=N writes the delay; nothing by default or on a bad value', opts, () => {
  const f = line();
  assert.equal(f(''), '');
  assert.equal(f('?mp=1&preload=1'), '');
  assert.equal(f('?cacheexpiry=0'), '');
  assert.equal(f('?cacheexpiry=601'), '');
  assert.equal(f('?cacheexpiry=abc'), '');
  assert.equal(f('?cacheexpiry=30'), 'cache expiry delay = 30\n');
  assert.equal(f('?x=1&cacheexpiry=120&y=2'), 'cache expiry delay = 120\n');
});

test('the line is written inside the [Cells] block', opts, () => {
  const i = src.indexOf("'[Cells]\\n'"), j = src.indexOf("'[Game]\\n'", i);
  assert.ok(i > 0 && j > i);
  assert.ok(src.slice(i, j).includes('omwCacheExpiryLine(location.search)'));
});
