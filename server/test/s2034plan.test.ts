// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2375: s2034 plays findings 429, 431, 434, 530, 765, 1122, 1125 and 1126 in one journey. Its measures rest on
// numbers of the retail masters: a spear whose thrust and chop do not overlap, a man who is peaceful, alone and has 208
// health, a ring and a cuirass with one constant effect each, diseases that leave a fighter standing. This pins them
// without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s2034');
const gone = skipWithout(FILE);
const skip = gone || (MW && existsSync(join(MW, 'Tribunal.esm')) && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail masters under play/mwdata');
type Rec = { type: string; subs: [string, Buffer][] };
type Plan = {
  managedPeer: boolean; ROOM: { name: string; via: string; far: number[] }; MAN: { rec: string; health: number }; PIT: { name: string; at: number[] };
  DUEL: { rec: string; ref: number; quest: string; from: number; to: number; faction: string; rank: number };
  SPELL: { hurt: string; least: number; own: string }; SPEAR: { id: string; blunt: number; thrust: number; cut: number }; DAGGER: string;
  RING: { id: string; slot: number; points: number }; CUIRASS: { id: string; slot: number; points: number }; SICK: string[];
};
const plan = async (): Promise<Plan> => await scenarioExports(FILE!) as unknown as Plan;

let cached: Promise<{ rec: (type: string, id: string) => Rec; has: (type: string, id: string) => boolean; sub: (r: Rec, n: string) => Buffer; zstr: (b?: Buffer) => string }> | null = null;
/** The last definition of a record over the three masters. */
const records = () => cached ??= (async () => {
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<Rec>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const all = new Map<string, Rec>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (['WEAP', 'NPC_', 'CLOT', 'ARMO', 'ENCH', 'SPEL', 'GMST'].includes(r.type)) all.set(`${r.type}:${zstr(sub(r, 'NAME')).toLowerCase()}`, r);
  }
  const rec = (type: string, id: string): Rec => { const r = all.get(`${type}:${id.toLowerCase()}`); assert.ok(r, `${type} ${id} is in no master`); return r; };
  return { rec, has: (type: string, id: string) => all.has(`${type}:${id.toLowerCase()}`), sub: (r: Rec, n: string) => { const b = sub(r, n); assert.ok(b, `${r.type} has ${n}`); return b; }, zstr };
})();
type Effect = { id: number; attr: number; range: number; dur: number; min: number; max: number };
const effects = (r: Rec): Effect[] => r.subs.filter(([k]) => k === 'ENAM').map(([, b]) => ({ id: b.readInt16LE(0), attr: b.readInt8(3), range: b.readInt32LE(4), dur: b.readInt32LE(12), min: b.readInt32LE(16), max: b.readInt32LE(20) }));

test('s2034: one scenario, managed peer, a JOURNEY.md row', { skip: gone }, async () => {
  assert.equal((await plan()).managedPeer, true);
  srcMatch(journeyText(), journeyRow('s2034'));
});

test('s2034: Vonden Mano stands alone in the Practice Room, peaceful, 208 health, no resistance to the first spell', { skip }, async () => {
  const p = await plan(), { db } = await retail(), { rec, has, sub, zstr } = await records();
  const room = p.ROOM.name.toLowerCase();
  assert.deepEqual(placesOf(db, p.MAN.rec).map((x) => x.cell), [room]);
  assert.deepEqual([...db.placed.values()].filter((x) => x.cell.toLowerCase() === room && has('NPC_', x.id)).map((x) => x.id.toLowerCase()), [p.MAN.rec], 'nobody else to join in');
  assert.ok(placesOf(db, p.ROOM.via).some((x) => x.cell === room), 'the door the script lines run on');
  assert.ok(placesOf(db, 'furn_de_practice_mat').some((x) => x.cell === room && dist(x.pos!, { x: p.ROOM.far[0]!, y: p.ROOM.far[1]!, z: p.ROOM.far[2]! }) < 40), 'B stands on the far mat');
  assert.ok(Math.hypot(p.ROOM.far[0]! - placesOf(db, p.MAN.rec)[0]!.pos![0]!, p.ROOM.far[1]! - placesOf(db, p.MAN.rec)[0]!.pos![1]!) > 400, 'out of A\'s fight');
  const man = rec('NPC_', p.MAN.rec), d = sub(man, 'NPDT'), ai = sub(man, 'AIDT');
  assert.equal(d.length, 52, 'his numbers are written down, not worked out');
  assert.equal(d.readUInt16LE(38), p.MAN.health);
  assert.ok(ai[2]! < 80, `Fight ${ai[2]}: a blow makes a private copy`);
  assert.ok(!man.subs.some(([k, b]) => k === 'SCRI' && zstr(b)), 'no script of his own');
  // A Dark Elf resists fire (75%), so the spell is frost.
  assert.equal(zstr(sub(man, 'RNAM')).toLowerCase(), 'dark elf');
  const [hurt, ...more] = effects(rec('SPEL', p.SPELL.hurt));
  assert.deepEqual([hurt!.id, hurt!.range, hurt!.min, more.length], [16, 1, p.SPELL.least, 0], 'Frost Damage on touch, one effect');
  const own = effects(rec('SPEL', p.SPELL.own));
  assert.deepEqual([own.length, own[0]!.id, own[0]!.range], [1, 75, 0], 'Restore Health on self: nobody else is touched');
});

test('s2034: a thrust of the iron spear is never as weak as its best chop or slash', { skip }, async () => {
  const p = await plan(), { rec, sub } = await records();
  const w = sub(rec('WEAP', p.SPEAR.id), 'WPDT'); // weight f, value i, type s, health s, speed f, reach f, enchant s, chop, slash, thrust
  assert.equal(w.readInt16LE(8), 6, 'a spear');
  const [chopMax, slashMax, thrustMin] = [w[23]!, w[25]!, w[26]!];
  assert.deepEqual([Math.max(chopMax, slashMax), thrustMin], [p.SPEAR.blunt, p.SPEAR.thrust]);
  assert.ok(p.SPEAR.blunt < p.SPEAR.cut && p.SPEAR.cut < p.SPEAR.thrust);
  assert.ok([0, 1].includes(sub(rec('WEAP', p.DAGGER), 'WPDT').readInt16LE(8)), 'the dagger of the duel is a one-handed blade');
});

test('s2034: the ring fortifies Intelligence by 10 and the cuirass Health by 50, for as long as they are worn', { skip }, async () => {
  const p = await plan(), { rec, sub, zstr } = await records();
  const enchant = (type: string, id: string) => { const e = rec('ENCH', zstr(sub(rec(type, id), 'ENAM'))); assert.equal(sub(e, 'ENDT').readInt32LE(0), 3, `${id}: a constant effect`); return effects(e); };
  const ring = enchant('CLOT', p.RING.id);
  assert.deepEqual(ring.filter((e) => e.attr === 1).map((e) => [e.id, e.min, e.max]), [[79, p.RING.points, p.RING.points]]);
  assert.ok(ring.every((e) => e.id === 79), 'attributes only: nothing that moves magicka by itself');
  assert.deepEqual(enchant('ARMO', p.CUIRASS.id).map((e) => [e.id, e.min, e.max]), [[80, p.CUIRASS.points, p.CUIRASS.points]]);
  for (const [type, it] of [['CLOT', p.RING], ['ARMO', p.CUIRASS]] as const) assert.ok(!rec(type, it.id).subs.some(([k, b]) => k === 'SCRI' && zstr(b)), `${it.id} has no script`);
});

test('s2034: Bolvyn Venim comes to the pit at HR_Archmaster 50 and his death there writes 70', { skip }, async () => {
  const p = await plan(), { db } = await retail();
  assert.ok([...db.placed].some(([k, x]) => x.id.toLowerCase() === p.DUEL.rec && k.includes(String(p.DUEL.ref))), `${p.DUEL.rec} is ref ${p.DUEL.ref}`);
  const ring = [...db.scripts].find(([k]) => k.toLowerCase() === 'vivecarenascript');
  assert.ok(ring);
  srcMatch(code(ring[1]), new RegExp(`GetJournalIndex HR_Archmaster == ${p.DUEL.from}[\\s\\S]*bolvyn venim`, 'i'));
  srcMatch(code(scriptOn(db, p.DUEL.rec).text), new RegExp(`HR_Archmaster >= ${p.DUEL.from}[\\s\\S]*Journal "?HR_Archmaster"? ${p.DUEL.to}`, 'i'));
});

test('s2034: eight diseases, none touches Strength, Endurance, health or movement by paralysis; 200 rolls of the retail chance', { skip }, async () => {
  const p = await plan(), { rec, sub } = await records();
  assert.equal(new Set(p.SICK).size, 8);
  for (const s of p.SICK) {
    const r = rec('SPEL', s);
    assert.ok([2, 3].includes(sub(r, 'SPDT').readInt32LE(0)), `${s} is a blight or a common disease`);
    for (const e of effects(r)) assert.ok(e.id === 17 && ![0, 5].includes(e.attr), `${s}: Drain Attribute ${e.attr} (effect ${e.id})`);
  }
  const chance = sub(rec('GMST', 'fDiseaseXferChance'), 'FLTV').readFloatLE(0) / 100;
  assert.ok((1 - chance) ** (p.SICK.length * 25) < 0.01, 'the build before the fix passes less than once in a hundred');
});
