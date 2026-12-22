// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1637 (finding 163): s1569 splits TR_MHAttack's fabricants between two unpartied friends. This
// pins, without a browser, that its kills go one blow at a time at one body (proof 16cdd7c5: blows
// every 1.5 s against a lagging tally overkilled the hulkin and left no living verm).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1569-fabricant-split-unpartied.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
type Row = { dead?: boolean; net?: number; hp?: number } | undefined;
type Mod = { blowFor: (rec: string, row: Row, dmg?: number) => string; HULKIN: string; VERM: string };

test('s1569: one file, the blow aims at the probe body while it stands, else the nearest living', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1569-/.test(f)), ['s1569-fabricant-split-unpartied.mjs']);
  const m = await import(FILE) as Mod;
  assert.equal(m.blowFor(m.VERM, { dead: false, net: 77, hp: 120 }), 'hitnet:77:80');
  assert.equal(m.blowFor(m.VERM, { dead: true, net: 77 }), `hitn:${m.VERM}:80`);
  assert.equal(m.blowFor(m.VERM, undefined), `hitn:${m.VERM}:80`);
});

test('s1569: killTo waits for each blow to settle (no fixed-cadence blows against a lagging tally)', { skip }, () => {
  const s = readFileSync(FILE, 'utf8');
  const body = s.slice(s.indexOf('async function killTo'), s.indexOf('export default async function run'));
  srcMatch(body, /await c\.cmd\(blowFor\(rec, row\)\)/);
  srcMatch(body, /t2\.n > n0/);
  assert.ok(!/hitn:\$\{rec\}:80`\);\s*await ctx\.sleep\(1_500\)/.test(body), 'the old blow-every-1.5 s loop is gone');
});

test('s1569 (OT3-1637, proof 13): no standing copy after the split is not a finding (guard kills are every witness\'s); stage 30 is the check', { skip }, () => {
  const s = readFileSync(FILE, 'utf8');
  const run = s.slice(s.indexOf('export default async function run'));
  assert.ok(!/draws no standing \$\{rec\} after the 2\+2 split/.test(run), 'a fabricant the guards killed must not be a finding');
  assert.ok(!/if \(gone\) return finish\(\)/.test(run), 'step 4 (TR_MHAttack 30) must always run');
  srcMatch(run, /if \(!standing\.get\(`\$\{c\.name\}\|\$\{rec\}`\)\) continue;/);
  srcMatch(run, /stageWithin\(c, QUEST, 30, 60_000\)/);
});
