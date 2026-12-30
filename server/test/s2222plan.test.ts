// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2222 takes a quest's escort and a hired sword along: its judges tell "came along" from "left behind", and every line, door, guide, marker and place it
// uses is the retail masters'. Places a companion must come to are further apart than what counts as beside.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, factsOf } from './esmfacts';
// @ts-expect-error -- plain .mjs tool without types
import { sub, zstr } from '../tools/esm-reader.mjs';
import { doorAt, field, fightOf, off, readEsm, type P, type Placed } from './esmrooms';

const NAME = 's2222-two-companions-on-the-road.mjs', FILE = join(SCEN_DIR, NAME);
type Row = P & { dead?: boolean };
interface Plan {
  CLAIMS: Record<string, string>; HALL: string; PLATES: string; CALDERA: string; TEMPLE: string; STREET: string; GUIDES: Record<'balmora' | 'caldera', string>; ITERMEREL: string; ITERMEREL_REF: number; FOES: string[];
  JOB: { npc: string; topic: string; info: string; before: [string, number] }; TRAVEL: { topic: string; ask: string[]; follow: { choice: number; info: string }; wait: { choice: number; info: string } };
  AT: Record<'hallDoor' | 'hallMid' | 'hallFar' | 'platesDoor' | 'streetPlates' | 'streetHall' | 'calderaDoor' | 'calderaFar' | 'depotFar' | 'courtHall' | 'templeGate', P> & { walk: P[] };
  VIA: Record<string, string>; NEAR: number; BESIDE: number; APART: number; STAYED: number; SOLO_MS: number; LAST_MS: number; timeoutMs: number;
  cameAlong(s: { to: string; crossed: boolean; row: Row | null; me: P }): void; leftBehind(s: { to: string; crossed: boolean; row: Row | null }): void;
  bothFirst(came: number[], crossed: number[]): boolean; foundAgain(s: { before: P; row: Row | null; me: P }): void; endOf(seen: { t: number; row: { hp: number; dead?: boolean } | null }[]): string; fought(s: { who: string; end: string; hits: string[]; others: string[] }): [string, string]; hitsOn(lines: string[], foe: string): string[];
}
const plan = async () => await import(FILE) as Plan;
const noScen = !existsSync(FILE) ? 'wasm-build/ is not part of the server image' : false;
const noData = noScen || (!MW || !existsSync(join(MW, 'Tribunal.esm')) ? 'no retail Tribunal.esm' : false);

test('s2222: what counts as coming along, as left behind and as a fight', { skip: noScen }, async () => {
  const p = await plan(), me = { x: 0, y: 0, z: 0 }, row = { x: 60, y: 0, z: 0 };
  p.cameAlong({ to: 'x', crossed: true, row, me });
  assert.throws(() => p.cameAlong({ to: 'x', crossed: false, row, me }), /never brought them/, 'finding 2104: a body on the screen is not enough');
  assert.throws(() => p.cameAlong({ to: 'x', crossed: true, row: null, me }), /not on their player's screen/);
  assert.throws(() => p.cameAlong({ to: 'x', crossed: true, row: { ...row, x: 900 }, me }), /900 u/);
  assert.throws(() => p.cameAlong({ to: 'x', crossed: true, row: { ...row, dead: true }, me }), /dead/);
  p.leftBehind({ to: 'x', crossed: false, row: null });
  assert.throws(() => p.leftBehind({ to: 'x', crossed: true, row: null }), /brought along/);
  assert.throws(() => p.leftBehind({ to: 'x', crossed: false, row }), /should not be/);
  const far = { x: 3000, y: 0, z: 0 };
  p.foundAgain({ before: me, row, me: far });
  p.foundAgain({ before: me, row: { x: 900, y: 0, z: 0 }, me: far }); // on the way to their player
  assert.throws(() => p.foundAgain({ before: me, row: { x: -900, y: 0, z: 0 }, me: far }), /they stood at/);
  assert.throws(() => p.foundAgain({ before: me, row: null, me: far }), /gone/);
  const hits = p.hitsOn(['L@0x1[x]:\t[mp] hit on peer: kwama forager by calvus horatius ok=true health=4', '[mp] hit on peer: Generated:0x10 by kwama forager ok=true'], p.FOES[0]!);
  assert.deepEqual(hits, ['calvus horatius']);
  const how = (s: Parameters<Plan['fought']>[0]) => p.fought(s)[0];
  assert.equal(how({ who: 'calvus horatius', end: 'dead', hits, others: ['itermerel'] }), 'ok');
  assert.equal(how({ who: 'itermerel', end: 'dead', hits, others: ['calvus horatius'] }), 'skip');
  assert.equal(how({ who: 'itermerel', end: 'dead', hits: [], others: [] }), 'ok', 'his spells leave no line');
  assert.equal(how({ who: 'itermerel', end: 'dead', hits: ['ernand thierry'], others: [] }), 'skip', 'somebody else killed it');
  assert.equal(how({ who: 'itermerel', end: 'stands', hits: ['itermerel'], others: [] }), 'bad');
  assert.equal(how({ who: 'itermerel', end: 'vanished', hits: [], others: [] }), 'skip', 'an enemy that vanished is nobody\'s kill');
  assert.equal(how({ who: 'itermerel', end: 'missing', hits: [], others: [] }), 'skip', 'an enemy that never came');
  const at = (t: number, hp: number | null, dead = false) => ({ t: t * 1000, row: hp === null ? null : { hp, dead } });
  assert.equal(p.endOf([at(0, 45), at(1, 45), at(2, 0, true)]), 'dead');
  assert.equal(p.endOf([at(0, 45), at(1, 20), at(2, null), at(3, null)]), 'stands', 'a gap of a second is no death');
  assert.equal(p.endOf([at(0, 45), at(1, 20), at(2, null), at(6, null)]), 'dead', 'hurt, and gone for five seconds');
  assert.equal(p.endOf([at(0, 45), at(1, 45), at(2, null), at(9, null)]), 'vanished', 'never hurt');
  assert.equal(p.endOf([at(0, 45), at(1, null), at(2, 45)]), 'stands');
  assert.ok(p.LAST_MS <= 15 * 60_000 && p.SOLO_MS < p.LAST_MS && p.timeoutMs >= p.LAST_MS + 5 * 60_000);
  assert.equal(p.bothFirst([100, 162], [225, 267]), true, 'finding 3865: both players gone before the first companion');
  assert.equal(p.bothFirst([100, 292], [218, 411]), false);
  assert.equal(p.bothFirst([100], [225, 267]), false);
  const src = readFileSync(FILE, 'utf8');
  for (const n of Object.keys(p.CLAIMS)) assert.ok(src.split(n).length > 2, `point ${n} is judged somewhere`);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2222 | ${NAME} |`));
});

test('s2222: the lines are the retail ones', { skip: noData }, async () => {
  const p = await plan(), { infos, npcs } = await factsOf(join(MW!, 'Morrowind.esm'));
  const line = (id: string, actor: string, topic: string) => {
    const i = infos.find((x) => x.id === id);
    assert.ok(i && i.actor === actor && i.topic === topic, `INFO ${id} is ${actor}'s line about "${topic}"`);
    return i.result.toLowerCase();
  };
  const job = line(p.JOB.info, p.JOB.npc, p.JOB.topic);
  assert.ok(/journal mg_escortscholar2 10/.test(job) && /itermerel"?->enable/.test(job), job);
  for (const id of p.TRAVEL.ask) assert.match(line(id, p.ITERMEREL, p.TRAVEL.topic), new RegExp(`"follow me\\." ${p.TRAVEL.follow.choice} "wait here\\." ${p.TRAVEL.wait.choice}`));
  assert.match(line(p.TRAVEL.follow.info, p.ITERMEREL, p.TRAVEL.topic), /^aifollowcell player/);
  assert.match(line(p.TRAVEL.wait.info, p.ITERMEREL, p.TRAVEL.topic), /^aiwander/);
  const rides = (guide: string, to: string) => assert.ok(npcs.get(guide)!.travel.some((t) => t.cell === to), `${guide} goes to ${to}`);
  rides(p.GUIDES.balmora, p.CALDERA);
  rides(p.GUIDES.caldera, p.HALL);
});

test('s2222: the doors, the markers and the places', { skip: noData }, async () => {
  const p = await plan(), s1981 = await import(join(SCEN_DIR, 's1981-two-hire-the-same-mercenary.mjs')) as { COURT: string; DEPOT: string; AT: Record<'courtDoor' | 'depotDoor', P> };
  const { rooms } = readEsm(join(MW!, 'Morrowind.esm'), [p.HALL, p.PLATES, p.CALDERA]), palace = readEsm(join(MW!, 'Tribunal.esm'), [s1981.COURT, s1981.DEPOT, p.TEMPLE]).rooms;
  const refs = (cell: string): Placed[] => (rooms.get(cell) ?? palace.get(cell))!, inn = s1981.AT;
  assert.equal(refs(p.PLATES).find((r) => r.id === p.ITERMEREL)?.n, p.ITERMEREL_REF);
  /** The door at `at` leads to `cell` ('' = out of doors) and puts a player down at `lands`. */
  const leads = (from: string, at: P, cell: string, lands: P) => {
    const d = doorAt(refs(from), at);
    assert.equal(d.cell ?? '', cell, `${from}: the door at ${at.x},${at.y}`);
    assert.ok(off(d.to!, lands) < 5, `${from}: it puts a player down at ${JSON.stringify(d.to)}`);
  };
  leads(p.PLATES, p.AT.platesDoor, '', p.AT.streetPlates);
  leads(p.HALL, p.AT.hallDoor, '', p.AT.streetHall);
  assert.equal(doorAt(refs(p.CALDERA), p.AT.calderaDoor).cell ?? '', '');
  leads(s1981.COURT, inn.courtDoor, s1981.DEPOT, inn.depotDoor);
  assert.equal(doorAt(refs(s1981.DEPOT), inn.depotDoor).cell, s1981.COURT);
  assert.equal(doorAt(refs(p.TEMPLE), p.AT.templeGate).cell, s1981.COURT);
  assert.ok(refs(p.TEMPLE).some((r) => r.id === 'templemarker'), 'Almsivi Intervention from the palace ends in the temple courtyard, one door on');
  assert.ok(![s1981.COURT, s1981.DEPOT].some((c) => refs(c).some((r) => r.id === 'templemarker')));
  // Out of doors: the way back into the guild hall and into Caldera, and what Caldera's Intervention finds.
  const all = await factsOf(join(MW!, 'Morrowind.esm')), cellAt = (x: P) => [Math.floor(x.x / 8192), Math.floor(x.y / 8192)] as const;
  for (const q of [p.AT.streetPlates, p.AT.streetHall, ...p.AT.walk]) assert.equal(cellAt(q).join(), p.STREET);
  const out = doorAt(refs(p.CALDERA), p.AT.calderaDoor).to!;
  assert.equal(cellAt(out).join(), '-2,2');
  const [cx, cy] = cellAt(out), rings = all.refs.filter((r) => r.id === 'templemarker' && /^-?\d+,-?\d+$/.test(r.cell)).map((r) => ({ cell: r.cell, at: r.cell.split(',').map(Number) as [number, number] }))
    .map((m) => ({ cell: m.cell, ring: Math.max(Math.abs(m.at[0] - cx), Math.abs(m.at[1] - cy)), south: m.at[1] < cy }));
  const near = Math.min(...rings.map((r) => r.ring)), first = rings.filter((r) => r.ring === near).sort((x, y) => Number(y.south) - Number(x.south))[0]!; // the engine walks a ring from the south-west
  assert.equal(first.cell, p.STREET);
  for (const [cell, id] of Object.entries(p.VIA)) {
    const there = /^-?\d+,-?\d+$/.test(cell) ? all.refs.some((r) => r.cell === cell && r.id === id) : refs(cell).some((r) => r.id === id);
    assert.ok(there, `${id} stands in ${cell}`);
  }
  // A companion who should come to a spot starts further off than "beside", and near enough to go along.
  const guideLands = (guide: string, to: string): P => { const [x, y, z] = all.npcs.get(guide)!.travel.find((t) => t.cell === to)!.pos as [number, number, number]; return { x, y, z }; };
  const apart: [string, P, P][] = [['Caldera, from the guide to the door', guideLands(p.GUIDES.balmora, p.CALDERA), p.AT.calderaDoor], ['Caldera', p.AT.calderaDoor, p.AT.calderaFar], ['depot', p.AT.depotFar, inn.depotDoor],
    ['courtyard', inn.courtDoor, p.AT.courtHall], ['hall, far', p.AT.hallDoor, p.AT.hallFar], ['hall, mid', p.AT.hallDoor, p.AT.hallMid], ['street', p.AT.streetHall, p.AT.walk[1]!], ['guide and door', guideLands(p.GUIDES.caldera, p.HALL), p.AT.hallDoor]];
  for (const [what, x, y] of apart) assert.ok(off(x, y) > p.APART + 128, `${what}: ${Math.round(off(x, y))} u`);
  for (const [at, door] of [[p.AT.calderaFar, p.AT.calderaDoor], [p.AT.depotFar, inn.depotDoor], [p.AT.hallMid, p.AT.hallDoor]] as [P, P][]) assert.ok(off(at, door) < p.NEAR - 50, 'told to wait near enough to be taken along by mistake');
  const steps = [p.AT.streetPlates, ...p.AT.walk];
  for (let i = 1; i < steps.length; i++) assert.ok(off(steps[i - 1]!, steps[i]!) > p.BESIDE && off(steps[i - 1]!, steps[i]!) < p.NEAR - 200, 'a step nobody is carried on');
});

test('s2222: the enemies attack on sight, and a companion\'s sword can hurt them', { skip: noData }, async () => {
  const p = await plan(), { recs } = readEsm(join(MW!, 'Morrowind.esm'), [], ['CREA', 'SPEL']);
  const spells = (id: string) => recs.get(`CREA:${id}`)!.subs.filter(([k]) => k === 'NPCS').map(([, v]) => String(zstr(v)).toLowerCase());
  const shrugsOff = (id: string) => spells(id).some((sp) => recs.get(`SPEL:${sp}`)!.subs.some(([k, b]) => k === 'ENAM' && b.readInt16LE(0) === 98)); // 98: resist normal weapons
  assert.ok(shrugsOff('scamp'), 'the check finds the immunity of a scamp');
  assert.ok(p.FOES.length === 2 && p.FOES[0] !== p.FOES[1], 'two kinds: the body of the first must not be taken for the second');
  for (const id of p.FOES) {
    const foe = recs.get(`CREA:${id}`)!, stats = field(foe, 'NPDT');
    assert.ok(fightOf(foe) >= 80 && !sub(foe, 'SCRI'), `the ${id} attacks on sight, and no script of its own steers it`);
    assert.ok(!shrugsOff(id), `the combat AI rates every normal weapon 0 against the ${id}: he would use his fists, which only tire it`);
    // The second is the last thing of the play: it has to outlive Itermerel's scroll of Elemental Burst, which kills 23 health before the hired sword is there (r-s2222c).
    const [least, most] = id === p.FOES[0] ? [20, 5] : [45, 12];
    assert.ok(stats.readInt32LE(40) >= least! && [0, 1, 2, 3, 4, 5].every((i) => stats.readInt32LE(68 + i * 4) <= most!), `the ${id} lasts a few blows and is no great danger to a companion`);
    assert.deepEqual(spells(id), [], `the ${id} casts nothing`);
  }
});
