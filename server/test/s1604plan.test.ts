// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1690 (finding 196): s1604's shape, and its townsfolk read from Morrowind.esm: each PEACEFUL
// target is a Fight <= 40 NPC with no script (no OnDeath journal), placed in Seyda Neen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1604-midfight-joiner-keeps-the-kill.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MWDATA = process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata');
const ESM = join(MWDATA, 'Morrowind.esm');

test('s1604: one scenario of that id; fork, then the party, then the kill, then the split', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1604-/.test(f)), ['s1604-midfight-joiner-keeps-the-kill.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  const run = s.slice(s.indexOf('export default async function run'));
  const blow = run.indexOf('hitUntil(ctx, a'), party = run.indexOf('partyUp('), kill = run.indexOf('killUntil(ctx, a'), leave = run.indexOf("social:PartyLeave:");
  assert.ok(blow > 0 && blow < party && party < kill && kill < leave, 'A strikes unpartied, B joins mid-fight, the copy dies, the party splits');
  srcMatch(run, /phase\.fork_death_witness/);
  srcMatch(run, /phase\.fork_gathered/); // finding 682: who partied up mid-fight is taken into the fight
  srcMatch(run, /settledTallyOf\(b, rec\)/);
  assert.ok(run.lastIndexOf('settledTallyOf(') < run.indexOf('leavesMidFight(ctx, f, a, rec)'), 'finding 771 comes after everything judged before');
});

test('s1604: witnessLines counts only lines that name a witness, after the mark', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as { witnessLines: (l: object[], from?: number) => object[] };
  assert.equal(m.witnessLines([{ witnesses: 1 }, { witnesses: 0 }, { witnesses: 2 }], 1).length, 1);
  const g = await import(pathToFileURL(FILE).href) as { gatheredInto: (l: object[], id: string | undefined, from?: number) => object[] };
  assert.equal(g.gatheredInto([{ id: 'x' }, { id: 'y' }, { id: 'x' }], 'x', 1).length, 1);
  assert.equal(g.gatheredInto([{}], undefined).length, 0, 'no fork, nobody was taken in');
});

test('s1604, finding 771: judged only when the page was closed in the middle of one fight against two; each fault fails by name', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as { twoAgainstOne: (s: object, a: string, b: string) => string | null; staysDead: (s: object) => void };
  const began = [{ id: 'x', refId: 'Eldafire' }, { id: 'x', refId: 'teleri helvi' }], killed = [{ id: 'x', refId: 'teleri helvi', refKey: 'c:1:1' }];
  const why = (s: object) => m.twoAgainstOne({ began, killed, ended: [], ...s }, 'teleri helvi', 'eldafire');
  assert.equal(why({}), null);
  assert.equal(why({ ended: [{ id: 'other' }] }), null);
  assert.match(why({ ended: [{ id: 'x' }] })!, /had ended/);
  assert.match(why({ killed: [] })!, /never counted/);
  assert.match(why({ began: [began[0], { id: 'y', refId: 'teleri helvi' }] })!, /two fights/);
  assert.match(why({ began: [began[1]] })!, /no private fight began with eldafire/);
  m.staysDead({ stood: false, fact: 'dead', kills: 1 });
  assert.throws(() => m.staysDead({ stood: true, fact: 'nothing', kills: 1 }), /stands there again/);
  assert.throws(() => m.staysDead({ stood: false, fact: 'forked', kills: 1 }), /says "forked"/);
  assert.throws(() => m.staysDead({ stood: false, fact: 'dead', kills: 2 }), /counts 2 kills/);
});

test('s1604: the PEACEFUL townsfolk are unscripted, Fight <= 40, and placed in Seyda Neen (Morrowind.esm)', { skip: existsSync(ESM) && !skip ? false : 'no retail Morrowind.esm' }, async () => {
  const { readRecords, sub, zstr } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href) as {
    readRecords: (p: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: object, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const { PEACEFUL } = await import(pathToFileURL(join(DIR, '_phase.mjs')).href) as { PEACEFUL: string[] };
  const npc = new Map<string, { fight: number; script: string }>();
  const placed = new Set<string>();
  for (const r of readRecords(ESM)) {
    if (r.type === 'NPC_') {
      const aidt = sub(r, 'AIDT');
      npc.set(zstr(sub(r, 'NAME')).toLowerCase(), { fight: aidt ? aidt[2]! : -1, script: zstr(sub(r, 'SCRI')) });
    } else if (r.type === 'CELL') {
      const data = sub(r, 'DATA');
      if (!data || (data.readUInt32LE(0) & 1) !== 0 || data.readInt32LE(4) !== -2 || data.readInt32LE(8) !== -9) continue;
      for (const [k, v] of r.subs) if (k === 'NAME') placed.add(zstr(v).toLowerCase());
    }
  }
  for (const id of PEACEFUL) {
    const n = npc.get(id);
    assert.ok(n, `${id} is an NPC_`);
    assert.ok(n.fight >= 0 && n.fight <= 40, `${id} Fight ${n.fight}`);
    assert.equal(n.script, '', `${id} runs no script (no OnDeath journal: finding 197 is s1605's ground)`);
    assert.ok(placed.has(id), `${id} is placed in -2,-9`);
  }
});
