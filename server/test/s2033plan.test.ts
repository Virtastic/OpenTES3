// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2033 (OT3-2375: a second computer, and things that must not be lost): the lines it clicks do what it waits for, the
// people, the barrel and the guard stand where it goes, nobody starts with the potion it counts, and its own reading of
// a character's record tells a loss. Skips without wasm-build/ or the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, arrivalsInto, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';

type P = { x: number; y: number; z: number };
type Line = { topic: string; offer: string; choice: number };
type Rec = { journal: Record<string, number>; topics: string[]; kills: { rec: string; n: number } | null; bounty: number };
type Scen = {
  POTION: string; BAZAAR: string; COURT: string; COURT_AT: P; GUARD: string;
  RING: { id: string; barrel: string; cell: string; way: P[] };
  SELLER: { rec: string; price: number; quest: string; stage: number; first: { topic: string; info: string }; sale: Line & { sold: string } };
  RAT: { rec: string; greets: string; stay: { choice: number; info: string } };
  CALVUS: Line & { rec: string; ref: number; health: number; price: number; taken: string; quest: string };
  serverEnv: () => Record<string, string>; missingOf: (was: Rec, now: Rec) => string[];
};
const FILE = scenarioFile('s2033');
const noFile = skipWithout(FILE);
const skip = retailSkip(FILE) || (existsSync(join(MW!, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm');
const scen = async () => await scenarioExports(FILE!) as unknown as Scen;
const flat = (p: P, q: P) => Math.hypot(p.x - q.x, p.y - q.y);

test('s2033 is in JOURNEY.md, and its hook opens the share of a creature named', { skip: noFile }, () => {
  assert.match(journeyText(), journeyRow('s2033'));
  const lua = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua');
  if (existsSync(lua)) assert.match(readFileSync(lua, 'utf8'), /wantMerchant and types\.Creature\.objectIsInstance\(obj\)/);
});

test('s2033: what a second computer is missing is said, one word for each kind', { skip: noFile }, async () => {
  const { missingOf } = await scen();
  const was: Rec = { journal: { ms_badpets: 110 }, topics: ['selling off'], kills: { rec: 'calvus horatius', n: 1 }, bounty: 40 };
  assert.deepEqual(missingOf(was, { ...was, journal: { MS_BadPets: 110 }, topics: ['selling off', 'more'] }), []);
  const empty = missingOf(was, { journal: {}, topics: [], kills: null, bounty: 0 });
  assert.equal(empty.length, 4, empty.join('; '));
});

test('s2033: the lines, the places and the packs are the retail ones', { skip }, async () => {
  const s = await scen(), { db, doors, items } = await retail();
  const line = (topic: string, id: string, actor: string): string => {
    const i = infoOf(db, topic, id);
    assert.ok(i && i.actor === actor, `INFO ${id} is ${actor}'s line about "${topic}"`);
    return i.result.toLowerCase().replace(/\s+/g, ' ');
  };
  // Rerlas Mon and the rat.
  const m = s.SELLER;
  line(m.first.topic, m.first.info, m.rec);
  assert.match(line(m.sale.topic, m.sale.offer, m.rec), new RegExp(`pack rat\\." ${m.sale.choice}`));
  const sold = line(m.sale.topic, m.sale.sold, m.rec);
  for (const want of [`placeatpc, ${s.RAT.rec}`, `player->removeitem gold_001 ${m.price}`, `journal "${m.quest.toLowerCase()}" ${m.stage}`]) assert.ok(sold.includes(want), want);
  assert.match(line('greeting 0', s.RAT.greets, s.RAT.rec), new RegExp(`"stay" ${s.RAT.stay.choice} `));
  assert.match(line('greeting 0', s.RAT.stay.info, s.RAT.rec), /^aiwander 0 0 0/);
  assert.match(scriptOn(db, s.RAT.rec).text.toLowerCase(), new RegExp(`getjournalindex ${m.quest.toLowerCase()} = ${m.stage}[\\s\\S]*set companion to 1`));
  // Calvus.
  const c = s.CALVUS;
  assert.match(line(c.topic, c.offer, c.rec), new RegExp(`250 gold\\." ${c.choice}`));
  const hired = line(c.topic, c.taken, c.rec);
  for (const want of [`player->removeitem gold_001 ${c.price}`, 'set companion to 1', 'aifollow player', `journal ${c.quest.toLowerCase()} 1`]) assert.ok(hired.includes(want), want);

  // Who stands where.
  const at = (id: string, cell: string): P => {
    const p = placesOf(db, id).filter((x) => x.cell.toLowerCase() === cell.toLowerCase());
    assert.equal(p.length, 1, `${id} stands once in ${cell}`);
    return { x: p[0]!.pos![0]!, y: p[0]!.pos![1]!, z: p[0]!.pos![2]! };
  };
  at(m.rec, s.BAZAAR);
  const calvus = at(c.rec, s.COURT), guard = at(s.GUARD, s.COURT);
  assert.ok(flat(calvus, s.COURT_AT) < 1024, 'one step from him');
  assert.ok(flat(guard, s.COURT_AT) > 1000, 'the guard at the gate is far from where he falls');
  assert.ok(arrivalsInto(doors, s.COURT).some((p) => dist(p, s.COURT_AT) < 3), 'COURT_AT is where a door puts a player down');

  // The barrel, and the way to it from the ship's hatch.
  const barrel = at(s.RING.barrel, s.RING.cell);
  assert.ok(items.get(s.RING.barrel)!.items.includes(s.RING.id), 'the ring is in it');
  const hatch = doors.find((d) => d.cell === 'imperial prison ship' && d.dest === s.RING.cell);
  assert.ok(hatch, 'the hatch leads to the dock');
  let from: P = { x: hatch.arrive[0]!, y: hatch.arrive[1]!, z: hatch.arrive[2]! };
  for (const p of s.RING.way) {
    assert.ok(flat(from, p) < 1000, `a step of ${Math.round(flat(from, p))} u`);
    assert.equal(`${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`, s.RING.cell);
    from = p;
  }
  assert.ok(flat(from, barrel) < 150, 'it ends at the barrel');

  // The potion is a record, and neither companion nor rat starts with it; his health is under the blow.
  let potion = false, health = 0, ref = 0;
  for (const f of ['Morrowind.esm', 'Tribunal.esm']) {
    for (const r of readRecords(join(MW!, f)) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
      const id = zstr(sub(r, 'NAME')).toLowerCase();
      if (r.type === 'ALCH' && id === s.POTION) potion = true;
      if (r.type === 'NPC_' && id === c.rec) { const d = sub(r, 'NPDT') as Buffer; if (d.length === 52) health = d.readUInt16LE(38); }
      if (r.type === 'CELL' && id === s.COURT.toLowerCase()) {
        let n = 0;
        for (const [k, v] of r.subs) if (k === 'FRMR') n = v.readUInt32LE(0); else if (k === 'NAME' && n && zstr(v).toLowerCase() === c.rec) ref = n;
      }
    }
  }
  assert.ok(potion, `${s.POTION} is a potion`);
  assert.equal(health, c.health);
  assert.equal(ref, c.ref);
  for (const who of [c.rec, s.RAT.rec]) assert.ok(!items.get(who)!.items.includes(s.POTION), `${who} starts without it`);
  assert.ok(Number(s.serverEnv()['OMW_PRIVATE_SPAWN_TTL_MS']) >= 10_000, 'the server takes a time of 10 s and up');
});
