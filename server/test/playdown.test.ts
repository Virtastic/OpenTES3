// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1094: /play while the gateway restarts. No Caddy runs here: the block is read, its syntax is for
// `caddy validate`. Braces in the body would be taken for Caddy placeholders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const file = join(import.meta.dirname, '..', '..', 'deploy', 'Caddyfile');
test('finding 1094: /play answers with a page that asks again while the gateway is down', { skip: !existsSync(file) && 'deploy/ not in this tree' }, () => {
  const text = readFileSync(file, 'utf8');
  const block = /\n\thandle_errors \{([\s\S]*?)\n\t\}\n/.exec(text)?.[1] ?? '';
  const page = /respond `([^`]*)` 503\n/.exec(block)?.[1] ?? '';
  assert.ok(page.startsWith('<!doctype html>'), 'a page');
  assert.ok(!/[{}]/.test(page), 'no brace: Caddy would take it for a placeholder');
  assert.ok(page.includes('http-equiv="refresh"') && page.includes('href="/"'));
  assert.deepEqual([...block.matchAll(/^\t*path (.*)$/gm)].map((m) => m[1]), ['/play', '/auth/google/* /auth/discord/*'], 'no other path: the game reads /worlds errors itself');
  // Finding 1632: a round trip to the provider that comes back to a restarting gateway. Its state is gone: not the same address again.
  const signin = /handle @signindown \{[\s\S]*?respond `([^`]*)` 503\n/.exec(block)?.[1] ?? '';
  assert.ok(signin.startsWith('<!doctype html>') && !/[{}]/.test(signin));
  assert.ok(signin.includes('content="10;url=/play"') && signin.includes('interrupted'));
});
