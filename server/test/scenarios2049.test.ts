// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2049-s2051 (findings 980-982) are pinned without a browser: each imports, has its JOURNEY.md row, and on the retail
// masters every INFO, stage, NPC, cell and item they rely on is what the game has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const skip = existsSync(join(DIR, '_vampclan.mjs')) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const FILES = { s2049: 's2049-marara-waits-for-a-vampire.mjs', s2050: 's2050-clan-amulet-asks-once.mjs', s2051: 's2051-clan-outcast-beside-a-member.mjs' };
type At = { x: number; y: number; z: number };
type Line = { topic?: string; choice?: number; expectInfo: string };
type Mod = { default: unknown; managedPeer: boolean; QUEST: string; WHO: string; TOMB: string; LAIR: string; AMULET: string; CAST_OUT: number;
  AT: At & { a: At; b: At }; ASK: Line[]; END: Line[]; DECLINE: Line[] };
const load = async (f: string): Promise<Mod> => await import(join(DIR, f)) as Mod;

test('s2049-s2051 import, have unique ids and a JOURNEY.md row each', { skip }, async () => {
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), all = readdirSync(DIR);
  for (const [id, f] of Object.entries(FILES)) {
    assert.deepEqual(all.filter((x) => x.startsWith(`${id}-`)), [f], `${id} is unique`);
    assert.ok(journey.includes(`\n| ${id} | ${f} |`), `${id} has a row`);
    const m = await load(f);
    assert.equal(typeof m.default, 'function', id);
    assert.equal(m.managedPeer, true, id);
  }
});

test('s2049-s2051 use what the retail game has', { skip: skip || (MW ? false : 'no retail masters under play/mwdata') }, async () => {
  const tool = async (f: string) => await import(join(import.meta.dirname, '..', 'tools', f)) as Record<string, (...a: unknown[]) => unknown>;
  const { readRecords, zstr, sub, decode } = await tool('esm-reader.mjs') as unknown as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>;
    zstr: (b?: Buffer) => string; sub: (r: unknown, k: string) => Buffer | undefined; decode: (b: Buffer) => string };
  const [marara, amulet, outcast] = await Promise.all(Object.values(FILES).map(load)) as [Mod, Mod, Mod];
  const file = join(MW!, 'Morrowind.esm');
  const infos = new Map<string, { topic: string; actor: string; result: string }>(), scripts = new Map<string, string>();
  let dial = '';
  for (const r of readRecords(file)) {
    if (r.type === 'DIAL') dial = zstr(sub(r, 'NAME')).toLowerCase();
    else if (r.type === 'INFO') infos.set(zstr(sub(r, 'INAM')), { topic: dial, actor: zstr(sub(r, 'ONAM')).toLowerCase(), result: sub(r, 'BNAM') ? decode(sub(r, 'BNAM')!) : '' });
    else if (r.type === 'NPC_' || r.type === 'CLOT') scripts.set(zstr(sub(r, 'NAME')).toLowerCase(), zstr(sub(r, 'SCRI')).toLowerCase());
  }
  for (const [lines, stage] of [[marara.ASK, 20], [marara.END, 30], [marara.DECLINE, 40]] as const) {
    for (const l of lines) {
      assert.equal(infos.get(l.expectInfo)?.actor, marara.WHO, l.expectInfo);
      if (l.topic) assert.equal(infos.get(l.expectInfo)?.topic, l.topic);
    }
    assert.match(infos.get(lines.at(-1)!.expectInfo)!.result, new RegExp(`Journal "${marara.QUEST}" ${stage}`, 'i'));
  }
  assert.equal(scripts.get(marara.WHO), 'mararascript');
  assert.equal(scripts.get(amulet.AMULET), 'amuletaundaescript');
  assert.equal(scripts.get(outcast.WHO), 'vampire_aundae');
  const { load: scan } = await tool('scan-quests.mjs'), { defaultContentList } = await tool('content-args.mjs');
  const placed = [...(scan!(defaultContentList!(MW)) as { placed: Map<string, { id: string; cell: string; pos: number[] }> }).placed.values()];
  for (const [who, cell, ats] of [[marara.WHO, marara.TOMB, [marara.AT]], [outcast.WHO, outcast.LAIR, [outcast.AT.a, outcast.AT.b]]] as const) {
    const ref = placed.find((p) => p.id === who && p.cell === cell.toLowerCase());
    assert.ok(ref, `${who} stands in ${cell}`);
    for (const at of ats) assert.ok(Math.hypot(at.x - ref.pos[0]!, at.y - ref.pos[1]!) < 128 && Math.abs(at.z - ref.pos[2]!) < 32, `a place beside ${who}`);
  }
});
