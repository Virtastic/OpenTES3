// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2375: what s2036 (an evening on the road) takes from the retail masters: where its people, doors, anchors and path
// stand, which lines and scripts write the stages it waits for, and that each place is what the run says it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, ROOT, arrivalsInto, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s2036');
const gone = skipWithout(FILE);
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm + Bloodmoon.esm');
type P = { x: number; y: number; z: number };
type Place = { cell: string; at: P; via: string };
type M = {
  mustCome: (far: number) => number; farEnd: (p: P) => P;
  STREET: [P, P]; HALL: Place; MAZE: Place; WILD: Place; HOUSE: Place; SHOP: { cell: string; at: P; who: string }; CLAIMS: Record<string, string>; serverRules: string;
  ERRAND: { quest: string; open: number; done: number; topic: string; info: string; shirt: string; n: number; belt: string };
  SIP: { id: string; had: number; left: number };
  DREAM: { script: string; quest: string; dreamt: number; ritual: number; end: number; siege: [string, number] };
};
const load = async (): Promise<M> => await scenarioExports(FILE!) as unknown as M;
type Rec = { type: string; subs: [string, Buffer][] };
const reader = async () => await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<Rec>; zstr: (b?: Buffer) => string; sub: (r: Rec, n: string) => Buffer | undefined };

test('s2036: on the managed peer, with a JOURNEY.md row, a death that waits and a night of one\'s own', { skip: gone }, async () => {
  const m = await load();
  srcMatch(journeyText(), journeyRow('s2036'), 'JOURNEY.md has the s2036 row');
  assert.deepEqual(Object.keys(m.CLAIMS).map(Number).sort((a, b) => a - b), [695, 767, 801, 808, 986, 1159, 11592]);
  srcMatch(m.serverRules, /scriptClasses = true/);
  srcMatch(m.serverRules, /\[rules\]\ndowned = false\nrespawnDelaySeconds = [1-9]\d*\nrestSky = "personal"/);
});

test('767: Fargoth and Vodunius are in the phase tables, and the street is one edge of the path grid', { skip }, async () => {
  const m = await load(), { files } = await retail();
  const { FARGOTH, VODUNIUS, SEYDA } = await scenarioExports(join(ROOT, 'wasm-build', 'mp-scenarios', '_phase.mjs')) as Record<'FARGOTH' | 'VODUNIUS', { id: string; ref: string }> & { SEYDA: string };
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refs: Record<string, Record<string, { id: string }>> } };
  const refs = scan(files).refs[SEYDA]!;
  for (const n of [FARGOTH, VODUNIUS]) assert.equal(refs[n.ref]?.id, n.id, `${n.id} is a quest's: a follow makes a copy of the player's own`);
  const { readRecords, sub } = await reader();
  let edge = 0;
  for (const r of readRecords(files.find((f) => /Morrowind\.esm$/i.test(f))!)) {
    if (r.type !== 'PGRD') continue;
    const d = sub(r, 'DATA')!, pts = sub(r, 'PGRP'), con = sub(r, 'PGRC');
    if (d.readInt32LE(0) !== -2 || d.readInt32LE(4) !== -9 || !pts || !con) continue;
    const at: P[] = [], of: number[] = [];
    for (let o = 0; o + 16 <= pts.length; o += 16) { at.push({ x: pts.readInt32LE(o) - 16384, y: pts.readInt32LE(o + 4) - 73728, z: pts.readInt32LE(o + 8) }); of.push(pts[o + 13]!); }
    const is = (p: P, q: P) => p.x === q.x && p.y === q.y && p.z === q.z;
    for (let i = 0, c = 0; i < at.length; i++) for (let k = 0; k < of[i]!; k++, c++) if (is(at[i]!, m.STREET[0]) && is(at[con.readUInt32LE(4 * c)]!, m.STREET[1])) edge++;
  }
  assert.equal(edge, 1, 'the two corners are joined by a straight edge');
  const far = Math.hypot(m.STREET[0].x - m.STREET[1].x, m.STREET[0].y - m.STREET[1].y);
  assert.ok(far > 450 && far < 800, `${Math.round(far)} u: far enough to see him come, under the 800 u at which a jump leaves him behind`);
});

test('767: what is asked of Fargoth fits where he stood on 24 December, and who stands still never passes', { skip: gone }, async () => {
  const m = await load(), gap = (p: P, q: P) => Math.hypot(p.x - q.x, p.y - q.y);
  const before = { x: -10785, y: -71139, z: 200 }, after = { x: -10885, y: -71100, z: 207 }; // the simulator's "Follow on peer" lines, 65b8c54f
  const to = m.farEnd(before);
  assert.deepEqual(to, m.STREET[1], 'the walk leads away from him');
  assert.ok(gap(after, to) < 320 && gap(before, after) >= m.mustCome(gap(before, to)), 'the walk of that run counts');
  assert.deepEqual(m.farEnd(after), m.STREET[0], 'the second walk leads back');
  for (const far of [0, 300, 355, 500, 900]) assert.ok(m.mustCome(far) >= 60 && m.mustCome(far) <= 250, `${far} u`);
});

test('808, 801, 695: the mark, the maze and the wilds', { skip }, async () => {
  const m = await load(), { db, doors } = await retail();
  assert.ok(arrivalsInto(doors, m.HALL.cell).some((a) => Math.hypot(a[0]! - m.HALL.at.x, a[1]! - m.HALL.at.y) < 5), 'A lands where a door sets a player down');
  assert.ok(arrivalsInto(doors, m.WILD.cell).some((a) => dist(a, m.WILD.at) < 5), 'outside a cave door');
  for (const p of [m.HALL, m.MAZE, m.WILD]) assert.ok(placesOf(db, p.via).some((x) => x.cell === p.cell.toLowerCase()), `the anchor of ${p.cell}`);
  // No door of the wilds, nor of a cell beside it, leads into Balmora: only the arrival itself can be the town's point.
  const [cx, cy] = m.WILD.cell.split(',').map(Number) as [number, number];
  const near = (c: string): boolean => { const [x, y] = c.split(',').map(Number); return Math.abs(x! - cx) <= 1 && Math.abs(y! - cy) <= 1; };
  assert.deepEqual(doors.filter((d) => /^-?\d+,-?\d+$/.test(d.cell) && near(d.cell) && d.dest.startsWith('balmora,')).map((d) => d.id), []);
  // The maze: where the wolf's script puts the hunted; Hircine is silent until a script makes him speak; no door leads in.
  const were = code(String(db.scripts.get('werechangescript')));
  const spot = /PositionCell (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) \d+ "([^"]+)"/i.exec(were)!;
  assert.equal(spot[4], m.MAZE.cell);
  assert.ok(dist([Number(spot[1]), Number(spot[2]), Number(spot[3])], m.MAZE.at) < 2);
  srcMatch(code(String(db.scripts.get('hircine1script'))), /if \( speech == 0 \)\s*return/i);
  assert.deepEqual(doors.filter((d) => d.dest === m.MAZE.cell.toLowerCase() && !d.cell.startsWith('solstheim, mortrag glacier')).map((d) => d.cell), []);
  // Tribunal turns teleporting on every frame, everywhere but in Sotha Sil.
  srcMatch(code(String(db.scripts.get('tribunalmain'))), /if \( GetPCCell "Sotha Sil," == 1 \)\s*DisableTeleporting\s*else\s*EnableTeleporting/i);
  const rule = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'onewayroom.hpp');
  if (existsSync(rule)) {
    const prefix = /maze = "([^"]+)"/.exec(readFileSync(rule, 'utf8'))![1]!;
    assert.ok(m.MAZE.cell.toLowerCase().startsWith(prefix), 'the engine\'s rule covers this room');
    for (const p of [m.WILD, m.HALL]) assert.ok(!p.cell.toLowerCase().startsWith(prefix));
  }
});

test('1159: Bivale\'s line takes the shirts, pays the belt and writes the stage', { skip }, async () => {
  const m = await load(), { db, doors } = await retail(), e = m.ERRAND;
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string } };
  const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const r = f.answer(D, { npc: m.SHOP.who, topic: e.topic, cell: m.SHOP.cell, state: { journal: { [e.quest]: e.open }, items: { [e.shirt]: e.n } } });
  assert.equal(r.info, e.info);
  const does = code(r.result!);
  srcMatch(does, new RegExp(`Journal "?${e.quest}"? ${e.done}\\b`, 'i'));
  srcMatch(does, new RegExp(`Player->RemoveItem "${e.shirt}",? ${e.n}\\b`, 'i'));
  srcMatch(does, new RegExp(`Player->AddItem "${e.belt}",? 1\\b`, 'i'));
  assert.ok(placesOf(db, m.SHOP.who).some((p) => p.cell === m.SHOP.cell.toLowerCase()));
  assert.ok(arrivalsInto(doors, m.SHOP.cell).some((a) => dist(a, m.SHOP.at) < 5));
});

test('11592: the potion is one, a plain one, and neither the shop nor the errand gives another', { skip }, async () => {
  const m = await load(), { files } = await retail(), { readRecords, zstr, sub } = await reader();
  assert.deepEqual(files.flatMap((f) => [...readRecords(f)].filter((r) => zstr(sub(r, 'NAME')).toLowerCase() === m.SIP.id).map((r) => [r.type, zstr(sub(r, 'SCRI'))])), [['ALCH', '']]);
  assert.ok(m.SIP.had > m.SIP.left && m.SIP.left > 0, 'one is left: none at all could be a pack that was lost');
  assert.ok(![m.ERRAND.shirt, m.ERRAND.belt].includes(m.SIP.id));
});

test('986: the dream, the script\'s own number and the end of it; nobody lives in the house', { skip }, async () => {
  const m = await load(), { db, items } = await retail(), d = m.DREAM;
  const s = code(String(db.scripts.get(d.script.toLowerCase())));
  srcMatch(s, new RegExp(`GetJournalIndex ${d.siege[0]} >= ${d.siege[1]} \\)\\s*if \\( dreamcount == 0 \\)`, 'i'));
  srcMatch(s, new RegExp(`GetJournalIndex ${d.quest} < 10 \\)\\s*if \\( GetJournalIndex BM_Ceremony1 == 0 \\)[\\s\\S]{0,60}Journal ${d.quest} ${d.dreamt}\\s*set dreamcount to 1`, 'i'));
  srcMatch(s, new RegExp(`elseif \\( dreamcount == 1 \\)[\\s\\S]{0,200}GetJournalIndex ${d.quest} == ${d.ritual} \\)[\\s\\S]{0,120}Journal ${d.quest} ${d.end}\\b`, 'i'));
  assert.equal([...s.matchAll(new RegExp(`Journal ${d.quest} ${d.end}\\b`, 'gi'))].length, 1, 'only dreamcount 1 leads there');
  srcMatch(s, /if \( makewolf == 1 \)[\s\S]{0,60}set timer to 5[\s\S]{0,40}if \( timer < 5 \)/i, 'the dream is five seconds into the night: time to lose the link');
  assert.equal(placesOf(db, m.HOUSE.via).filter((p) => p.cell === m.HOUSE.cell.toLowerCase()).length, 1, 'one anchor');
  const actors = [...db.placed.values()].filter((p) => p.cell === m.HOUSE.cell.toLowerCase() && ['NPC_', 'CREA'].includes(items.get(p.id)?.type ?? ''));
  assert.deepEqual(actors.map((p) => p.id), []);
});
