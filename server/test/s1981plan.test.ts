// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1981 (findings 740, 742, 745, 747: two strangers hire Calvus Horatius): the lines it clicks do what it waits for,
// he stands where it starts, the doors lead where it goes, and he starts without the potion it counts.
// Skips without wasm-build/ or the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, factsOf } from './esmfacts';
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';

type P = { x: number; y: number; z: number };
type Rec = { type: string; subs: [string, Buffer][] };
type Scen = { REC: string; REF: number; COURT: string; DEPOT: string; AT: Record<'courtDoor' | 'depotDoor' | 'depotFar', P>;
  HIRE: { topic: string; offer: string; choice: number; taken: string; price: number };
  PLAN: { topic: string; ask: string; wait: { choice: number; info: string }; follow: { choice: number; info: string } } };
const FILE = join(SCEN_DIR, 's1981-two-hire-the-same-mercenary.mjs');
const skip = !existsSync(FILE) ? 'wasm-build/ is not part of the server image' : !MW || !existsSync(join(MW, 'Tribunal.esm')) ? 'no retail Tribunal.esm' : false;

test('s1981: the lines, the doors and the mercenary are the retail ones', { skip }, async () => {
  const s = await import(FILE) as Scen, esm = join(MW!, 'Tribunal.esm');
  const { infos } = await factsOf(esm);
  const line = (id: string, topic: string) => {
    const i = infos.find((x) => x.id === id);
    assert.ok(i && i.topic === topic && i.actor === s.REC, `INFO ${id} is his line about "${topic}"`);
    return i.result.toLowerCase();
  };
  assert.match(line(s.HIRE.offer, s.HIRE.topic), new RegExp(`250 gold\\." ${s.HIRE.choice}`));
  const hired = line(s.HIRE.taken, s.HIRE.topic);
  for (const want of [`player->removeitem gold_001 ${s.HIRE.price}`, 'set companion to 1', 'set contract_calvus to 1', 'aifollow player']) assert.ok(hired.includes(want), want);
  const ask = line(s.PLAN.ask, s.PLAN.topic);
  assert.ok(ask.includes(`"wait here for me." ${s.PLAN.wait.choice}`) && ask.includes(`"follow me, and watch my back." ${s.PLAN.follow.choice}`));
  assert.match(line(s.PLAN.wait.info, s.PLAN.topic), /^aiwander/);
  assert.match(line(s.PLAN.follow.info, s.PLAN.topic), /^aifollow player/);

  const cells = new Map<string, { n: number; id: string; at?: P; to?: P; cell?: string }[]>();
  let carries: string[] = [];
  const xyz = (v: Buffer): P => ({ x: v.readFloatLE(0), y: v.readFloatLE(4), z: v.readFloatLE(8) });
  for (const r of readRecords(esm) as Iterable<Rec>) {
    if (r.type === 'NPC_' && zstr(sub(r, 'NAME')).toLowerCase() === s.REC) carries = r.subs.filter(([k]) => k === 'NPCO').map(([, v]) => zstr(v.subarray(4)).toLowerCase());
    const name = r.type === 'CELL' ? zstr(sub(r, 'NAME')) : '';
    if (name !== s.COURT && name !== s.DEPOT) continue;
    const refs: { n: number; id: string; at?: P; to?: P; cell?: string }[] = [];
    for (const [k, v] of r.subs) {
      const cur = refs[refs.length - 1];
      if (k === 'FRMR') refs.push({ n: v.readUInt32LE(0), id: '' });
      else if (cur && k === 'NAME') cur.id = zstr(v).toLowerCase();
      else if (cur && k === 'DODT') cur.to = xyz(v);
      else if (cur && k === 'DNAM') cur.cell = zstr(v);
      else if (cur && k === 'DATA' && v.length === 24) cur.at = xyz(v);
    }
    cells.set(name, refs);
  }
  assert.equal(cells.get(s.COURT)!.find((x) => x.id === s.REC)?.n, s.REF, 'he stands in the courtyard');
  assert.ok(carries.length > 0 && !carries.includes('p_restore_health_s'), 'he starts without the potion');
  const off = (p: P, q: P) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  // door:enter takes the nearest load door of the cell.
  const leads = (from: string, p: P) => cells.get(from)!.filter((x) => x.to && x.at).sort((x, y) => off(x.at!, p) - off(y.at!, p))[0]!;
  const inn = leads(s.COURT, s.AT.courtDoor);
  assert.equal(inn.cell, s.DEPOT);
  assert.ok(off(inn.to!, s.AT.depotDoor) < 3, 'it comes in at depotDoor');
  for (const p of [s.AT.depotDoor, s.AT.depotFar]) assert.equal(leads(s.DEPOT, p).cell, s.COURT);
  const grounds = [...cells.values()].flat().filter((x) => x.to).map((x) => x.to!);
  for (const [k, p] of Object.entries(s.AT)) assert.ok(grounds.some((g) => off(g, p) < 3), `${k} is where a door puts a player down`);
  assert.ok(off(s.AT.depotFar, s.AT.depotDoor) > 300, 'far enough from the door to tell the two apart');
});
