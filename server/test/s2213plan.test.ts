// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2213 judges finding 1782 by six attributes: the disease gives and takes what the retail record says, and a gain laid on twice is seen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';
import { readEsm } from './esmrooms';

const NAME = 's2213-corprus-is-counted-once.mjs', FILE = join(SCEN_DIR, NAME);
type Attrs = Record<string, number>;
interface Plan { DISEASE: string; GAINS: string[]; LOSES: string[]; off: (b: Attrs, n: Attrs, up: number, down: number) => string }
const plan = async () => await import(FILE) as Plan;

test('s2213: sees a gain laid on twice, one that is lost, and harm that stays', { skip: !existsSync(FILE) }, async () => {
  const p = await plan(), all = [...p.GAINS, ...p.LOSES], before = Object.fromEntries(all.map((a) => [a, 40]));
  const now = (up: number, down: number) => Object.fromEntries(all.map((a) => [a, 40 + (p.GAINS.includes(a) ? up : -down)]));
  assert.equal(p.off(before, now(4, 4), 4, 4), '');
  assert.match(p.off(before, now(7, 4), 4, 4), /^strength 7 instead of 4, endurance 7 instead of 4$/);
  assert.match(p.off(before, now(0, 0), 3, 0), /strength 0 instead of 3/);
  assert.match(p.off(before, now(3, 3), 3, 0), /willpower -3 instead of/);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2213 | ${NAME} |`));
});
test('s2213: the disease in the master', { skip: !existsSync(FILE) || !MW }, async () => {
  const p = await plan(), rec = readEsm(join(MW!, 'Morrowind.esm'), [], ['SPEL']).recs.get(`SPEL:${p.DISEASE}`)!;
  const names = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
  const of = (effect: number) => rec.subs.filter(([k, v]) => k === 'ENAM' && v.readInt16LE(0) === effect).map(([, v]) => { assert.deepEqual([v.readInt32LE(16), v.readInt32LE(20)], [1, 1]); return names[v.readInt8(3)]!; });
  assert.deepEqual(of(79).sort(), [...p.GAINS].sort()); // Fortify Attribute
  assert.deepEqual(of(17).sort(), [...p.LOSES].sort()); // Drain Attribute
});
