// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2159 judges findings 736 and 738 from what it saw: a good run passes, each fault put back fails under its own finding,
// and a reload that came too early proves nothing. The trainer, the farmhouse, the bowl and the line are the retail ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, SERVICE, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2159-the-trainer-and-the-bowl.mjs');
const opts = { skip: !existsSync(FILE) };
interface Plan { CLAIMS: Record<string, string>; JUDGE: Record<string, (seen: object) => unknown>; SHOP: string; TRAINER: string; HOME: string; WIFE: string;
  WIFE_AT: { x: number; y: number; z: number }; QUEST: string; BOWL: string; TOPIC: string; THANKS: string }
const plan = async () => await import(FILE) as Plan;

test('s2159: each finding passes on a good run and fails on its own fault', opts, async () => {
  const p = await plan();
  assert.deepEqual(Object.keys(p.CLAIMS).sort(), ['736', '738']);
  const trained = { from: 20, rose: 21, after: 21, gold0: 1200, gold1: 1000 };
  assert.equal(p.JUDGE['738']!(trained), true);
  assert.equal(p.JUDGE['738']!({ ...trained, after: 20, gold1: 1200 }), false, 'nothing kept: not judged');
  assert.throws(() => p.JUDGE['738']!({ ...trained, after: 20 }), /200 gold is gone/, 'finding 738');
  assert.throws(() => p.JUDGE['738']!({ ...trained, gold1: 1200 }), /nothing was paid/, 'finding 040');
  assert.throws(() => p.JUDGE['738']!({ ...trained, after: 22 }), /2 points/);
  const one = { before: 5, line: 6, reload: 6, stored: 6 };
  p.JUDGE['736']!({ A: one, B: one });
  assert.throws(() => p.JUDGE['736']!({ A: one, B: { before: 5, line: 5, reload: 5, stored: 5 } }), /B's Mercantile went 5 -> 5/, 'finding 736');
  assert.throws(() => p.JUDGE['736']!({ A: { ...one, reload: 7, stored: 7 }, B: one }), /A's Mercantile is 7 after a reload/, 'added twice');
  assert.throws(() => p.JUDGE['736']!({ A: one, B: { ...one, reload: 5, stored: 5 } }), /B's Mercantile is 5 after a reload/);
});

test('s2159 on the retail master', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  assert.ok((f.npcs.get(p.TRAINER)!.services & SERVICE.Training) !== 0);
  assert.equal(f.refs.find((r) => r.id === p.TRAINER)?.cell, p.SHOP);
  const wife = f.refs.filter((r) => r.id === p.WIFE);
  assert.equal(wife.length, 1);
  assert.equal(wife[0]!.cell, p.HOME);
  assert.ok(Math.hypot(wife[0]!.pos[0]! - p.WIFE_AT.x, wife[0]!.pos[1]! - p.WIFE_AT.y, wife[0]!.pos[2]! - p.WIFE_AT.z) < 2);
  const line = f.infos.find((i) => i.id === p.THANKS)!;
  assert.deepEqual([line.topic.toLowerCase(), line.actor.toLowerCase()], [p.TOPIC, p.WIFE]);
  const r = line.result.toLowerCase();
  assert.ok(r.includes(`removeitem ${p.BOWL} 1`) && r.includes('modmercantile 1') && r.includes(`journal ${p.QUEST.toLowerCase()} 100`), line.result);
});
