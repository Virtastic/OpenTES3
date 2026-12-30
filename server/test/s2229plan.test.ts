// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2229 (findings 2420, 2421, 2423) without a browser: the spell, the person and the gems are what the retail master says, and the journey
// is played with a model of the game, with the three mends, without each of them, and with its own standing broken.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, journeyRow, journeyText, retail, retailSkip, scenarioFile, skipWithout } from './sideplan';

const file = scenarioFile('s2229');
interface Plan {
  SCROLL: string; CHARM: number; CHARM_S: number; NPC: string; SHOP: string; GEM: string; HANDED: string; KEPT: string;
  journey: (ctx: unknown, h: unknown) => Promise<void>;
  soulsOf: (s: string) => Record<string, number>; storedSouls: (d: unknown) => Record<string, number>;
}
const plan = async () => await import(file!) as Plan;

test('s2229: the Charm, the guest and the souls are the master\'s', { skip: retailSkip(file) }, async () => {
  const { SCROLL, CHARM, CHARM_S, NPC, SHOP, GEM, HANDED, KEPT } = await plan(), { db } = await retail();
  srcMatch(journeyText(), journeyRow('s2229'), 'JOURNEY.md has the s2229 row');
  assert.ok([...db.placed.values()].some((p) => p.id.toLowerCase() === NPC && p.cell.toLowerCase() === SHOP.toLowerCase()), `${NPC} is in the tradehouse`);
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const ids = new Set<string>();
  let charm: number[][] = [], on = '';
  const effects = new Map<string, number[][]>();
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'MISC' || r.type === 'CREA') ids.add(id);
    if (r.type === 'BOOK' && id === SCROLL) on = zstr(sub(r, 'ENAM')).toLowerCase();
    if (r.type === 'ENCH') effects.set(id, r.subs.filter(([n]) => n === 'ENAM').map(([, b]) => [b.readInt16LE(0), ...[4, 12, 16, 20].map((o) => b.readInt32LE(o))]));
  }
  charm = effects.get(on) ?? [];
  assert.deepEqual(charm, [[44, 1, CHARM_S, 0, CHARM]], 'one effect: Charm, touch, its seconds, 0 to its strength');
  for (const id of [GEM, HANDED, KEPT]) assert.ok(ids.has(id), `${id} exists`);
});

type Faults = { piles?: boolean; runsOut?: boolean; stays?: boolean; back?: boolean; misses?: boolean; weak?: boolean; noGems?: boolean; slow?: boolean; lostInTalk?: boolean };
/** A model of what hands() reaches: a clock, one liking, one pack on page and record. */
async function play(o: Faults): Promise<string> {
  const { journey, CHARM_S, HANDED, KEPT } = await plan();
  const said: string[] = [], base = 40;
  const strength = [20, 45, 30, 10, 55, 25]; // of each reading
  let t = 0, talk = false, n = 0, ends: { at: number; by: number }[] = [], pack: Record<string, number> = {};
  const running = () => { ends = ends.filter((e) => e.at > t || (talk && !o.runsOut) || o.stays === true); return ends.reduce((k, e) => k + e.by, 0); };
  const h = {
    now: () => t, start: async () => {}, ready: async () => {},
    liking: async () => { t += 500; if (o.lostInTalk && talk) throw new Error('the client is gone'); return Math.min(100, base + running()); },
    cast: async () => { t += 3_000; running(); if (o.misses) return false; if (!o.piles) ends = []; ends.push({ at: t + CHARM_S * 1000, by: o.weak ? 1 : strength[n++ % strength.length]! }); return true; },
    talk: async () => { t += o.slow ? 70_000 : 4_000; running(); talk = true; }, talking: async () => talk, bye: async () => { running(); talk = false; },
    stock: async () => { pack = o.noGems ? { empty: 1 } : { [HANDED]: 1, [KEPT]: 1, empty: 1 }; },
    login: async () => {}, page: async () => ({ ...pack }), record: async () => ({ ...pack }),
    handIn: async () => { delete pack[HANDED]; if (o.back) { delete pack.empty; pack[HANDED] = 1; } }, errors: () => [],
  };
  const ctx = { log: (l: string) => said.push(l), sleep: async (ms: number) => { t += ms; running(); } };
  const end = await journey(ctx, h).then(() => 'passed', () => 'threw');
  return [end, ...said.filter((l) => l.startsWith('VERDICT '))].join('\n');
}

test('s2229: each fault fails its own finding, and a journey that stood badly judges nothing it did not see', { skip: skipWithout(file) }, async () => {
  srcMatch(await play({}), /^passed\nVERDICT 2420 PASS: .*\nVERDICT 2421 PASS: .*\nVERDICT 2423 PASS: /);
  srcMatch(await play({ piles: true }), /^threw\nVERDICT 2420 FAIL: 8 readings on top of one that ran.*100 -> 100.*\n(.*\n)*VERDICT 2423 PASS/);
  srcMatch(await play({ runsOut: true }), /^threw\nVERDICT 2420 PASS.*\nVERDICT 2421 FAIL: the Charm ran out in the middle.*\nVERDICT 2423 PASS/);
  srcMatch(await play({ stays: true }), /VERDICT 2421 FAIL: the Charm did not end with the talk/);
  srcMatch(await play({ back: true }), /^threw\nVERDICT 2420 PASS.*\nVERDICT 2421 PASS.*\nVERDICT 2423 FAIL: .*handed in is back on the page.*back on the record/);
  srcMatch(await play({ misses: true, back: true }), /^threw\nVERDICT 2420 NOT JUDGED.*\nVERDICT 2421 NOT JUDGED.*\nVERDICT 2423 FAIL/);
  srcMatch(await play({ slow: true }), /^threw\nVERDICT 2420 PASS.*\nVERDICT 2421 NOT JUDGED.*\nVERDICT 2423 PASS/);
  srcMatch(await play({ lostInTalk: true }), /^threw\nVERDICT 2420 PASS.*\nVERDICT 2421 NOT JUDGED: the client is gone.*\nVERDICT 2423 PASS/);
  srcMatch(await play({ weak: true }), /VERDICT 2421 NOT JUDGED.*\nVERDICT 2423 PASS/);
  srcMatch(await play({ noGems: true }), /^threw\nVERDICT 2420 PASS.*\nVERDICT 2421 PASS.*\nVERDICT 2423 NOT JUDGED/);
});

test('s2229: the gems are told apart by their soul, on the page and in the record', { skip: skipWithout(file) }, async () => {
  const { soulsOf, storedSouls, GEM } = await plan();
  assert.deepEqual(soulsOf('1xnil/nil/nil;2xnil/nil/Atronach_Storm'), { empty: 1, atronach_storm: 2 });
  assert.deepEqual(soulsOf('none'), {});
  assert.deepEqual(storedSouls({ inventory: [{ id: GEM, n: 3 }], itemStates: { [GEM]: [{ n: 1, soul: 'atronach_flame' }, { n: 1 }] } }), { atronach_flame: 1, empty: 2 });
});
