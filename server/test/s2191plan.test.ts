// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2191 judges findings 1501 and 1502 from two counts: a good run passes, a double and a loss each fail by name; the chest, what is in it and
// the places are the retail ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2191-loot-on-a-dead-line.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type At = { x: number; y: number; z: number };
type Counts = { pack: number; chest: number | null };
interface Plan { inOnePlace: (c: Counts, want: 'pack' | 'chest', where: string) => void; onPageChest: (text: unknown, id: string) => number | null;
  inChest: (doc: unknown, id: string) => number | null; HOUSE: string; KEEPER: string; TOWNSMAN: string; CHEST: { id: string; key: string };
  RING: string; AMULET: string; BESIDE: At; OUTSIDE: At; STREET: string; CLAIMS: Record<string, string>; timeoutMs: number }
const plan = async () => await import(FILE) as Plan;

test('s2191: passes on a good run, fails on each fault', opts, async () => {
  const p = await plan();
  p.inOnePlace({ pack: 1, chest: 0 }, 'pack', 'the record');
  p.inOnePlace({ pack: 0, chest: 1 }, 'chest', 'the page');
  assert.throws(() => p.inOnePlace({ pack: 1, chest: 1 }, 'pack', 'the record'), /there twice \(the record: 1 in the pack, 1 in the chest\)/);
  assert.throws(() => p.inOnePlace({ pack: 0, chest: 0 }, 'chest', 'the page'), /it is gone/);
  assert.throws(() => p.inOnePlace({ pack: 0, chest: 1 }, 'pack', 'the page'), /was undone/);
  assert.equal(p.onPageChest(`chest|${p.RING}=1xnil/nil/nil`, p.RING), 1);
  assert.equal(p.onPageChest(`chest|${p.RING}=none`, p.RING), 0);
  for (const no of [`chest|${p.RING}=no-holder`, `chest|${p.RING}=error:boom`, `chest|${p.AMULET}=1xnil/nil/nil`, null]) assert.equal(p.onPageChest(no, p.RING), null);
  const row = { items: [{ id: p.RING, n: 1 }] }, own = { items: [{ id: p.AMULET, n: 1 }] };
  assert.equal(p.inChest({ containers: { [p.CHEST.key]: row } }, p.RING), 1);
  assert.equal(p.inChest({ containers: { [p.CHEST.key]: { ...row, views: { a: own } } } }, p.RING), 0, 'the own view counts');
  assert.equal(p.inChest({ containers: {} }, p.RING), null);
  assert.throws(() => p.inChest({ containers: { [p.CHEST.key]: { ...row, views: { a: own, b: own } } } }, p.RING), /not alone/);
  assert.deepEqual(Object.keys(p.CLAIMS), ['1501', '1502']);
  assert.ok(p.timeoutMs <= 10 * 60_000);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2191-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2191 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2191: after a resume nothing is judged before the page has looked at its globals', opts, () => {
  const s = readFileSync(FILE, 'utf8'), back = s.indexOf('the line is back ('), look = s.indexOf('await looked();');
  assert.ok(back > 0 && look > back && look < s.indexOf("if (path !== 'resume')"), 'the wait stands in the resume itself, so both dead lines have it');
  assert.ok(s.indexOf('known = await globalsShown();') < s.indexOf('await cut();'), 'counted before the first dead line');
});

type Rec = { type: string; subs: [string, Buffer][] };
test('s2191 on the retail master', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  const { readRecords, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as { readRecords: (f: string) => Iterable<Rec>; zstr: (b?: Buffer) => string };
  const there = f.refs.filter((r) => r.cell === p.HOUSE && r.id === p.CHEST.id);
  assert.equal(there.length, 1, 'one such chest in the house');
  const [x, y, z] = there[0]!.pos as [number, number, number];
  assert.ok(Math.hypot(x - p.BESIDE.x, y - p.BESIDE.y, z - p.BESIDE.z) < 150, 'A stands beside it');
  assert.ok(f.refs.some((r) => r.cell === p.HOUSE && r.id === p.KEEPER), 'the way out runs on him');
  const cell = (at: { x: number; y: number }) => `${Math.floor(at.x / 8192)},${Math.floor(at.y / 8192)}`;
  assert.equal(cell(p.OUTSIDE), p.STREET);
  assert.ok(f.refs.some((r) => r.cell === p.STREET && r.id === p.TOWNSMAN), 'the way in runs on him');
  let floor = false, door = false;
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const at = (k: string) => r.subs.find((s) => s[0] === k)?.[1];
    if (r.type === 'CONT' && zstr(at('NAME')).toLowerCase() === p.CHEST.id) {
      const items = r.subs.filter((s) => s[0] === 'NPCO').map((s) => [zstr(s[1].subarray(4)).toLowerCase(), s[1].readInt32LE(0)]);
      for (const id of [p.RING, p.AMULET]) assert.deepEqual(items.filter((i) => i[0] === id), [[id, 1]], id);
    }
    if (r.type === 'PGRD' && zstr(at('NAME')) === p.HOUSE) {
      const g = at('PGRP')!;
      for (let o = 0; o + 16 <= g.length; o += 16) floor ||= g.readInt32LE(o) === p.BESIDE.x && g.readInt32LE(o + 4) === p.BESIDE.y && g.readInt32LE(o + 8) === p.BESIDE.z;
    }
    if (r.type !== 'CELL' || zstr(at('NAME')) !== p.HOUSE) continue;
    let ref = 0, id = '';
    for (const [k, v] of r.subs) {
      if (k === 'FRMR') { ref = v.readUInt32LE(0); id = ''; } else if (k === 'NAME' && ref) id = zstr(v).toLowerCase();
      if (id === p.CHEST.id && k === 'NAME') assert.equal(`c:${ref}:1`, p.CHEST.key);
      if (id === p.CHEST.id && k === 'FLTV') assert.equal(v.readInt32LE(0), 0, 'not locked');
      if (k === 'TNAM') assert.notEqual(id, p.CHEST.id, 'no trap');
      if (k === 'DODT') door ||= [p.OUTSIDE.x, p.OUTSIDE.y, p.OUTSIDE.z].every((c, i) => Math.round(v.readFloatLE(i * 4)) === c);
    }
  }
  assert.ok(floor, 'A stands on a path point');
  assert.ok(door, 'outside is where her door leads');
});
