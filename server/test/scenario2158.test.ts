// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2158 (a quest's fight left by Recall, death and reload: finding 1378) without a browser: it imports, it has its row,
// it asks for what it needs, and its judgement fails a calm Karrod, a wound nobody ordered and a crime.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios');
const FILE = 's2158-quest-fight-left-and-taken-up-again.mjs';
const skip = existsSync(join(DIR, FILE)) ? false : 'wasm-build/ is not in this build context';
type Mod = { default: unknown; managedPeer: boolean; serverRules: string; timeoutMs: number;
  judgeReturn(r: { hurt: boolean; orders: number; bounty: number }): string | null };
const load = async (): Promise<Mod> => await import(join(DIR, FILE)) as Mod;

test('s2158 has its JOURNEY.md row, the managed peer and the script classes on', { skip }, async () => {
  const m = await load();
  assert.equal(typeof m.default, 'function');
  assert.equal(m.managedPeer, true);
  assert.match(m.serverRules, /scriptClasses = true/);
  assert.ok(m.timeoutMs >= 12 * 60_000);
  assert.ok(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2158 | ${FILE} |`));
  assert.match(readFileSync(join(DIR, FILE), 'utf8'), /await settledAfterRespawn\(ctx, a\)/, 'a death answered twice (finding 2807) is over before A moves');
});

test('each way of leaving has its own verdict line', { skip }, () => {
  const src = readFileSync(join(DIR, FILE), 'utf8');
  for (const [key, what] of [[13781, 'a Recall'], [13782, 'a death'], [13783, 'a reload']]) assert.ok(src.includes(`way(${key}, 'after ${what}'`), `no way for ${key}`);
  assert.ok(src.includes('v.beat([25440]'), 'nor for the calm after a death (finding 2544)');
});

test('a return is judged by who struck, who ordered it and what it cost', { skip }, async () => {
  const { judgeReturn } = await load();
  assert.equal(judgeReturn({ hurt: true, orders: 1, bounty: 0 }), null);
  assert.match(String(judgeReturn({ hurt: false, orders: 0, bounty: 0 })), /did not touch A/); // before the fix
  assert.match(String(judgeReturn({ hurt: true, orders: 0, bounty: 0 })), /no order again/);
  assert.match(String(judgeReturn({ hurt: true, orders: 1, bounty: 40 })), /crime \(bounty 40\)/);
});
