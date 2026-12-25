// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2212 (findings 1892, 1893, 1896): what passes, what does not, what is not judged; the blows it reads; the retail records.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';

const FILE = join(SCEN_DIR, 's2212-blades-that-touch-their-wielder.mjs');
const opts = { skip: !existsSync(FILE) };
interface Verdict { judged: boolean; pass?: boolean; why: string }
interface Plan {
  judgeLights(o: object): Verdict; judgeOnce(o: object): Verdict; judgeStrength(o: object): Verdict;
  blowsIn(events: object[], t0: number): { at: number; success: boolean }[]; FOES: string[]; MACE: string; STAFF: string;
}
const plan = async () => await import(FILE) as Plan;
const said = (r: Verdict) => (r.judged ? (r.pass ? 'pass' : 'fail') : 'not judged');

test('s2212: a light for each blow that lands, none for a miss', opts, async () => {
  const p = await plan(), hits = [0, 3_000, 6_000];
  assert.equal(said(p.judgeLights({ hits, misses: 2, lights: 3 })), 'pass');
  assert.equal(said(p.judgeLights({ hits, misses: 2, lights: 5 })), 'fail'); // the misses too
  assert.equal(said(p.judgeLights({ hits, misses: 2, lights: 0 })), 'fail'); // before finding 1893
  assert.equal(said(p.judgeLights({ hits: [0, 900, 6_000], misses: 1, lights: 2 })), 'pass'); // two blows in one report
  assert.equal(said(p.judgeLights({ hits: [], misses: 9, lights: 0 })), 'not judged');
  assert.match(p.judgeLights({ hits, misses: 0, lights: 3 }).why, /no miss: that half is not judged/);
});

test('s2212: once on the wielder; and the mace', opts, async () => {
  const p = await plan(), mace = { hits: 1, before: 30, top: 38, after: 30, foeLived: true };
  assert.equal(said(p.judgeOnce({ hits: [1], most: 1 })), 'pass');
  assert.equal(said(p.judgeOnce({ hits: [1], most: 2 })), 'fail'); // before finding 1892
  assert.equal(said(p.judgeOnce({ hits: [1], most: 0 })), 'not judged');
  assert.equal(said(p.judgeStrength(mace)), 'pass');
  assert.equal(said(p.judgeStrength({ ...mace, top: 30 })), 'fail'); // before finding 1896
  assert.equal(said(p.judgeStrength({ ...mace, top: 30, foeLived: false })), 'not judged');
  assert.equal(said(p.judgeStrength({ ...mace, top: 60 })), 'fail'); // more than the mace can take
  assert.equal(said(p.judgeStrength({ ...mace, after: 38 })), 'fail'); // kept for good
  assert.equal(said(p.judgeStrength({ ...mace, hits: 0 })), 'not judged');
});

test('s2212: it reads the simulator\'s own lines, counts what the page writes, and has a row in JOURNEY.md', opts, async () => {
  const p = await plan(), at = '2026-12-23T07:00:00.000Z', t = Date.parse(at);
  const line = (ok: number, who: string) => ({ ts: at, text: `[mp] avatar blow: strength=0.5 success=${ok} victim="${who}" -> peer hit by=#3` });
  assert.deepEqual(p.blowsIn([line(1, p.FOES[0]!), line(0, p.FOES[0]!), line(1, 'rat'), { ts: at, text: 'other' }], t).map((b) => b.success), [true, false]);
  assert.equal(p.blowsIn([line(1, p.FOES[0]!)], t + 1).length, 0);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes('\n| s2212 | s2212-blades-that-touch-their-wielder.mjs |'));
  const lua = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua');
  if (existsSync(lua)) assert.ok(readFileSync(lua, 'utf8').includes("mp.set('selfLanded', json.encode(fx.landedOnUs))"));
});

test('s2212: the weapons do what it says, and the smugglers attack on sight', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const enchOf: Record<string, string> = {}, fx: Record<string, string[]> = {}, fight: Record<string, number> = {};
  for (const r of readRecords(join(MW!, 'Morrowind.esm')) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'WEAP' && (id === p.MACE || id === p.STAFF)) enchOf[id] = zstr(sub(r, 'ENAM')).toLowerCase();
    if (r.type === 'ENCH') fx[id] = r.subs.filter(([k]) => k === 'ENAM').map(([, b]) => [b.readInt16LE(0), b.readInt32LE(4), b.readInt32LE(12), b.readInt32LE(16), b.readInt32LE(20)].join('/'));
    if (r.type === 'NPC_' && p.FOES.includes(id)) fight[id] = sub(r, 'AIDT')!.readUInt8(2);
  }
  assert.ok(fx[enchOf[p.MACE]!]!.includes('85/1/30/1/15'), fx[enchOf[p.MACE]!]!.join(' ')); // Absorb Attribute, touch, 30 s, 1 to 15
  assert.ok(fx[enchOf[p.STAFF]!]!.includes('47/0/5/5/75'), fx[enchOf[p.STAFF]!]!.join(' ')); // Blind, on self, 5 s, 5 to 75
  assert.deepEqual(p.FOES.map((f) => fight[f]! >= 80), [true, true, true]);
});
