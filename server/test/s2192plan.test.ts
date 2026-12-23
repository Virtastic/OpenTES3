// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2192 judges finding 1485 from what B's page showed: a good run passes, each fault fails by name; the places, the answer and the
// stages are the retail ones; the lines it reads are the ones the server writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2192-your-old-kill-stands-in-a-friends-quest.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type At = { x: number; y: number; z: number };
type Hp = { a: number; b: number };
interface Plan { standsAlive: (rows: (object | null)[]) => void; bothHurt: (x: Hp, y: Hp) => void; countsForA: (k: { before?: number; after?: number }) => void;
  serverRules: string; timeoutMs: number; ENO: string; ORAN: string; JOIN: string; JOINED: string; HALL: string; CLUB: string; VIA: string; ENABLE: string; AT_A: At; AT_B: At }
const plan = async () => await import(FILE) as Plan;

test('s2192: passes on a good run, fails on each fault', opts, async () => {
  const p = await plan(), up = { dead: false, hp: 90 };
  p.standsAlive([null, null, up]);
  assert.throws(() => p.standsAlive([null, { dead: true, hp: 0 }]), /a corpse on B's screen/, 'finding 1485, as the old code left it');
  assert.throws(() => p.standsAlive([null, { dead: false, hp: 0 }]), /a corpse on B's screen/, 'shown, with no health');
  assert.throws(() => p.standsAlive([null, up, null]), /went from B's screen/);
  assert.throws(() => p.standsAlive([null, null]), /never came/);
  p.bothHurt({ a: 90, b: 90 }, { a: 62, b: 62 });
  assert.throws(() => p.bothHurt({ a: 90, b: 90 }, { a: 90, b: 60 }), /on A's screen/);
  assert.throws(() => p.bothHurt({ a: 90, b: 90 }, { a: 60, b: NaN }), /on B's screen/, 'gone is not hurt');
  p.countsForA({ before: 10, after: 90 }); p.countsForA({ before: 10, after: 80 });
  assert.throws(() => p.countsForA({ before: 10, after: 10 }), /is 10 after the kill/);
  assert.throws(() => p.countsForA({ before: 90, after: 90 }), /was 90 before/);
  assert.match(p.serverRules, /scriptClasses = true/);
  assert.ok(p.timeoutMs <= 15 * 60_000);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2192-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2192 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2192 on the retail master', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  const at = (id: string, cell: string) => {
    const all = f.refs.filter((r) => r.id === id);
    assert.deepEqual(all.map((r) => r.cell), [cell], id);
    return all[0]!.pos;
  };
  at(p.ENO, p.HALL);
  at(p.VIA, p.CLUB); // the ref A's line runs on; A and B stand in the same cell (lineTo CLUB)
  const oran = at(p.ORAN, p.CLUB);
  for (const spot of [p.AT_A, p.AT_B]) {
    const d = Math.hypot(oran[0]! - spot.x, oran[1]! - spot.y);
    assert.ok(d > 100 && d < 200 && Math.abs(oran[2]! - spot.z) < 30, `${Math.round(d)}`);
  }
  assert.ok(Math.hypot(p.AT_A.x - p.AT_B.x, p.AT_A.y - p.AT_B.y) > 40, 'A does not stand in B');
  const yes = f.infos.find((i) => i.id === p.JOINED);
  assert.deepEqual([yes?.topic, yes?.actor], [p.JOIN, p.ENO]);
  assert.match(yes!.result, /Journal MT_WritOran 10/i);
  assert.ok(yes!.result.toLowerCase().includes(p.ENABLE.toLowerCase()), "A's line is the answer's own");
  const said = readFileSync(join(MW!, 'Morrowind.esm')).toString('latin1');
  const script = said.slice(said.search(/begin bill_mt_writoran/i)).split('\0')[0]!;
  assert.match(script, /OnDeath == 1[\s\S]*Journal MT_WritOran 80[\s\S]*Journal MT_WritOran 90/i);
});
