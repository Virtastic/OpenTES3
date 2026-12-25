// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1699 (finding 220): s1640's shape. A spell bought above the purse, the Spells window held
// past FEE_PAIR_MS, then watched past it again: no fee_unpaid for the buyer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FEE_PAIR_MS, TALK_CREDIT_MS } from '../src/core/feepair';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1640-spell-fee-held-window.mjs');
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';
type Mod = { HOLD_MS: number; WATCH_MS: number; SPELLS: string[] };

test('s1640: one scenario of that id; buy, hold, close, watch, checks in order', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1640-/.test(f)), ['s1640-spell-fee-held-window.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /retail = true/);
  const run = s.slice(s.indexOf('export default async function run'));
  const at = (x: string) => run.indexOf(x);
  const order = [at("openService(a, 'SpellBuying')"), at('spellbuy:${id}'), at('got.price > purse0'), at('sleep(HOLD_MS)'), at('closeAll(a)'), at('sleep(WATCH_MS)'), at('const late'), at('noiseFor'), at('luaErrors()')];
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!)), `out of order: ${order}`);
});

test('s1640: the hold beats FEE_PAIR_MS but stays inside TALK_CREDIT_MS', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as Mod;
  assert.ok(m.HOLD_MS > FEE_PAIR_MS && m.HOLD_MS < TALK_CREDIT_MS, `${m.HOLD_MS}`);
  assert.ok(m.WATCH_MS > FEE_PAIR_MS);
  assert.ok(m.SPELLS.length > 0);
});

test('s1640: the bot command it needs exists in the client and the engine', { skip }, () => {
  const qb = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'questbot.lua');
  const cpp = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'luabindings.cpp');
  if (!existsSync(qb) || !existsSync(cpp)) return;
  srcMatch(readFileSync(qb, 'utf8'), /\^spellbuy:\(\.\+\)\$/);
  srcMatch(readFileSync(cpp, 'utf8'), /op == "spellbuy"/);
});
