// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1983 (finding 751: what Calvus uses in a fight): the things he is given are the kind that is used up, he has none of
// them to begin with, by the combat AI's own numbers he drinks before he shoots and shoots before he draws his sword,
// and the enemy attacks and can be hurt by them (a scamp cannot: immune to normal weapons). Skips without wasm-build/ or the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';
import { doorAt, field, fightOf, off, readEsm, text, type P, type Rec } from './esmrooms';

type Scen = { BOW: string; FOE: string; GIVEN: Record<string, number>; HALL: string; CELLAR: string; AT: Record<'court' | 'hall' | 'far', P> };
const FILE = join(SCEN_DIR, 's1983-what-calvus-uses-is-gone.mjs');
const skip = !existsSync(FILE) ? 'wasm-build/ is not part of the server image' : !MW || !existsSync(join(MW, 'Tribunal.esm')) ? 'no retail Tribunal.esm' : false;

test('s1983: bow, arrows, potions, enemy and Calvus are the retail ones, and he would use them', { skip }, async () => {
  const s = await import(FILE) as Scen;
  const { COURT, REC } = await import(join(SCEN_DIR, 's1981-two-hire-the-same-mercenary.mjs')) as { COURT: string; REC: string };
  const base = readEsm(join(MW!, 'Morrowind.esm'), [], ['WEAP', 'ALCH', 'CREA', 'NPC_', 'LEVC', 'SPEL']).recs;
  const trib = readEsm(join(MW!, 'Tribunal.esm'), [COURT, s.HALL, s.CELLAR], ['NPC_', 'CREA', 'LEVC']);
  const [arrow, potion] = Object.keys(s.GIVEN) as [string, string];
  const weapon = (id: string) => { const d = field(base.get(`WEAP:${id}`)!, 'WPDT'); return { type: d.readInt16LE(8), speed: d.readFloatLE(12), chop: (d[22]! + d[23]!) / 2 }; };
  assert.equal(weapon(s.BOW).type, 9, 'a bow');
  assert.equal(weapon(arrow).type, 12, 'arrows');

  const he = trib.recs.get(`NPC_:${REC}`)!;
  const carries = he.subs.filter(([k]) => k === 'NPCO').map(([, v]) => String(zstr(v.subarray(4))).toLowerCase());
  assert.ok(carries.length > 0 && ![s.BOW, arrow, potion].some((x) => carries.includes(x)), 'he starts without any of them');

  const num = new Map<string, number>(), costs = new Map<number, number>();
  for (const r of readRecords(join(MW!, 'Morrowind.esm')) as Iterable<Rec>) {
    if (r.type === 'GMST' && sub(r, 'FLTV')) num.set(text(r, 'NAME'), field(r, 'FLTV').readFloatLE(0));
    if (r.type === 'MGEF') costs.set(field(r, 'INDX').readInt32LE(0), field(r, 'MEDT').readFloatLE(4));
  }
  // spellpriority.cpp rateEffect: a fire shield (4) rates its cost, whoever is hurt; weaponpriority.cpp: a bow's
  // rating before the chance to hit, which only lowers it.
  const enam = base.get(`ALCH:${potion}`)!.subs.filter(([k]) => k === 'ENAM').map(([, b]) => b);
  assert.deepEqual(enam.map((b) => b.readInt16LE(0)), [4], 'a fire shield and nothing else');
  const drink = (enam[0]!.readInt32LE(16) * 0.1 * enam[0]!.readInt32LE(12)) * costs.get(4)! * num.get('fEffectCostMult')! * num.get('fAIMagicSpellMult')!;
  const strong = 1.5; // a weapon's damage by strength: 0.5 + 0.01 x strength, below 100
  const shoot = (weapon(s.BOW).chop + weapon(arrow).chop) * strong * weapon(s.BOW).speed * num.get('fAIRangeMeleeWeaponMult')!;
  assert.ok(drink > shoot, `the potion (${drink.toFixed(0)}) before the bow (at most ${shoot.toFixed(0)})`);

  const foe = base.get(`CREA:${s.FOE}`)!;
  assert.ok(fightOf(foe) >= 80 && !sub(foe, 'SCRI'), `the ${s.FOE} attacks on sight`);
  const shrugsOff = (id: string) => base.get(`CREA:${id}`)!.subs.filter(([k]) => k === 'NPCS').map(([, v]) => String(zstr(v)).toLowerCase())
    .some((sp) => base.get(`SPEL:${sp}`)!.subs.some(([k, b]) => k === 'ENAM' && b.readInt16LE(0) === 98)); // 98: resist normal weapons
  assert.ok(shrugsOff('scamp'), 'the check finds the immunity of a scamp');
  assert.ok(!shrugsOff(s.FOE), `a normal weapon hurts the ${s.FOE}: else the combat AI rates bow and sword 0 and he uses his fists`);

  const [court, hall, cellar] = [COURT, s.HALL, s.CELLAR].map((c) => trib.rooms.get(c)!);
  const somebody = (id: string) => ['NPC_', 'CREA', 'LEVC'].some((t) => trib.recs.has(`${t}:${id}`) || base.has(`${t}:${id}`));
  assert.deepEqual(cellar!.filter((x) => somebody(x.id)).map((x) => x.id), [], 'nobody in the basement: a guard would kill it for him');
  const down = doorAt(court!, s.AT.court), on = doorAt(hall!, s.AT.hall);
  assert.deepEqual([down.cell, on.cell], [s.HALL, s.CELLAR], 'the doors beside the two places');
  assert.ok(off(doorAt(hall!, down.to!).to!, s.AT.court) < 3 && off(doorAt(cellar!, on.to!).to!, s.AT.hall) < 3, 'where the way back puts a player down');
  for (const at of [s.AT.far, { ...s.AT.far, x: s.AT.far.x + 120 }]) { // A, and the enemy, which scriptspawn: puts 120 to the east
    const by = cellar!.filter((x) => x.at && !/^(in_mh_int_center|light_|northmarker)/.test(x.id)).map((x) => ({ id: x.id, d: Math.hypot(x.at!.x - at.x, x.at!.y - at.y) })).sort((x, y) => x.d - y.d)[0]!;
    assert.ok(by.d > 75, `room to stand at (${at.x},${at.y}): ${by.id} is ${by.d.toFixed(0)} away`);
  }
});
