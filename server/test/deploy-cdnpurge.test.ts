// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-694: deploy-compose.sh purges the CDN copy of the stable-named page files after the swap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const deploy = join(import.meta.dirname, '..', '..', 'deploy', 'deploy-compose.sh');

test('the CDN purge runs after the health wait and before the gates', { skip: !existsSync(deploy) && 'deploy/ not in this tree' }, () => {
  const s = readFileSync(deploy, 'utf8');
  const health = s.indexOf('wait_healthy || rollback');
  const purge = s.search(/^cdn_purge$/m);
  const gates = s.indexOf('say "8/8 gates');
  assert.ok(health > 0 && purge > 0 && gates > 0, 'all three steps present');
  assert.ok(health < purge && purge < gates, `order health ${health} < purge ${purge} < gates ${gates}`);
});

test('the purge names stable page files only and carries no secret', { skip: !existsSync(deploy) && 'deploy/ not in this tree' }, () => {
  const s = readFileSync(deploy, 'utf8');
  const body = s.slice(s.indexOf('cdn_purge_urls() {'), s.search(/^cdn_purge$/m));
  assert.match(body, /"files": urls\[i:i\+30\]/, 'purges by URL in batches of 30, never purge_everything');
  assert.doesNotMatch(body, /purge_everything|"hosts"|"prefixes"/);
  assert.doesNotMatch(body, /\/e\//, 'content-hashed engine files stay cached');
  assert.match(body, /CF_API_TOKEN_FILE:-\$HOME\/\.config\/opentes3\/cf-purge-token/, 'token comes from outside the repo');
  assert.doesNotMatch(s, /Bearer [A-Za-z0-9_-]{20,}/, 'no literal token');
  assert.match(s, /--no-cdn-purge\) CDN_PURGE=0/);
});
