// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2232 judges finding 1062 by two places of one companion: where the page draws him and where the simulator has him. The
// verdict must tell a page that gets his places from one that gets none, and must not judge what it did not see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';
import { fightOf, readEsm } from './esmrooms';

const CAVE = 'solstheim, gandrung caverns';
const NAME = 's2232-a-companion-is-where-you-see-him.mjs', FILE = join(SCEN_DIR, NAME), skip = !existsSync(FILE);
interface P { x: number; y: number; z: number }
interface Row { t: number; cell: string; me: number[] | null; key: string | null; batches: number; off: boolean; holds?: boolean; sent?: Record<string, number[]>; him: (P & { hz?: number; puppet: boolean; far: boolean; n: number; dead: boolean; id?: string; enabled?: boolean }) | null; wire: (P & { age: number }) | null }
interface Seen extends Row { sim: P | null; from: string | null; apart: number | null }
interface Plan { HIM: string; STEPS: { npc: string; stage: number }[]; APART: number;
  watchCopy: (w: unknown, rec: string, keyOf: (r: unknown) => string | null) => string; sentThere: (r: Seen) => string[]; simPlaces: (e: { ts: string; text: string }[]) => (P & { t: number })[];
  beside: (rows: Row[], log: (P & { t: number })[], jumps?: number[]) => Seen[];
  homings: (e: { ts: string; text: string }[]) => { t: number; room: string; gap: number | null }[]; overall: (d: { room: string; gap: number | null; r: string; why: string }[]) => [string, string]; judge: (rows: Seen[]) => [string, string]; ROOMS: [string, string, number[], number[]][]; DOORS: { min: number; cases: number }; route: (kind: string) => [[string, string, number[], number[]], boolean][] }
const plan = async () => await import(FILE) as Plan;

const T = 1_000_000, place = (x: number): P => ({ x, y: 0, z: 0 });
/** 20 s in one room, two rows a second. `real` and `drawn`: his x at i; `sent`: does the page get poses? */
const room = (real: (i: number) => number, drawn: (i: number) => number | null, sent = true): Row[] => Array.from({ length: 40 }, (_, i) => {
  const d = drawn(i);
  return { t: T + i * 500, cell: 'cave', me: [0, 0, 0], key: '3:7', batches: i, off: false, him: d === null ? null : { ...place(d), hz: 0, puppet: true, far: false, n: 1, dead: false }, wire: sent ? { ...place(real(i)), age: 50 } : null };
});
const log = (real: (i: number) => number) => [0, 10, 20, 30].map((i) => ({ t: T + i * 500, ...place(real(i)) }));
const walks = (i: number) => Math.min(i, 20) * 40;

test('s2232: a copy left behind is red, and it says whether the page got his places', { skip }, async () => {
  const p = await plan();
  const kept = p.judge(p.beside(room(walks, () => 0), []));
  assert.equal(kept[0], 'bad');
  assert.match(kept[1], /gets his places and does not draw them/);
  const none = p.judge(p.beside(room(walks, () => 0, false), log(walks)));
  assert.equal(none[0], 'bad');
  assert.match(none[1], /gets none of his places/);
  assert.equal(p.judge(p.beside(room(walks, () => null), []))[0], 'bad', 'not on the screen at all');
  // 65b8c54f: beside the player he stands still, 7,400 units from where he is drawn.
  assert.equal(p.judge(p.beside(room(() => 7_400, () => 0), []))[0], 'bad');
});
test('s2232: a copy that keeps up is green, one that proves nothing is not judged', { skip }, async () => {
  const p = await plan();
  assert.equal(p.judge(p.beside(room(walks, (i) => walks(i - 1)), []))[0], 'ok');
  assert.equal(p.judge(p.beside(room(walks, (i) => (i < 3 ? 5_000 : walks(i))), []))[0], 'ok', 'the first seconds after a door');
  assert.equal(p.judge(p.beside(room(walks, (i) => (i > 15 && i < 20 ? 5_000 : walks(i))), []))[0], 'ok', 'two seconds are a hitch');
  assert.match(p.judge(p.beside(room(walks, () => 0, false), []))[1], /known in only 0 looks/);
  assert.equal(p.judge([])[0], 'skip');
});
test('s2232: a log line of the room before says nothing about this one', { skip }, async () => {
  const p = await plan(), rows = room(walks, walks, false).map((r, i) => (i < 20 ? { ...r, cell: 'armory' } : r));
  const seen = p.beside(rows, [{ t: T + 19 * 500, ...place(9) }]);
  assert.equal(seen[19]!.from, 'log');
  assert.equal(seen[20]!.from, null);
  assert.equal(p.beside(room(walks, walks, false), log(walks), [T + 5_200])[12]!.from, null, 'nor one from before the last jump');
});
test('s2232: the watcher reads the page, and the log line is the one the simulator writes', { skip }, async () => {
  const p = await plan(), real = globalThis.setInterval, now = Date.now;
  let tick = (): void => {};
  try {
    globalThis.setInterval = ((f: () => void) => { tick = f; return 1; }) as unknown as typeof setInterval;
    Date.now = () => T;
    const w = { omw: { state: { cell: 'Solstheim, Gandrung Caverns', pose: '{"x":1,"y":2,"z":3}', actorBatchesIn: '17', actorProbe: JSON.stringify({ [p.HIM]: { x: 4, y: 5, z: 6, hz: 7, puppet: true, id: '0x3005c99', n: 1 } }) } },
      __omwActorTap: { last: { k: { t: T - 60, x: 8, y: 9, z: 10 } } }, __copy: [] as Row[] };
    p.watchCopy(w, p.HIM, () => 'k');
    tick();
    assert.deepEqual(p.sentThere({ ...w.__copy[0]!, sim: { x: 10, y: 9, z: 0 }, from: 'log', apart: 0 }), ['k']);
    assert.deepEqual(w.__copy, [{ t: T, cell: CAVE, me: [1, 2, 3], key: 'k', batches: 17, off: false, holds: false, sent: { k: [8, 9] }, him: { x: 4, y: 5, z: 6, hz: 7, puppet: true, far: false, n: 1, dead: false, id: '0x3005c99', enabled: undefined }, wire: { x: 8, y: 9, z: 10, age: 60 } }]);
  } finally { globalThis.setInterval = real; Date.now = now; }
  const text = 'L@0xc7[scripts/mp/companion.lua]:\t[mp] Follow on peer: saenus lusius leader=Generated:0x10 at 76; dest 76 away; pos=(10163,-9201,13303)';
  assert.deepEqual(p.simPlaces([{ ts: '2026-12-24T02:45:03.320Z', text }, { ts: '2026-12-24T02:45:03.320Z', text: 'x' }]), [{ t: Date.parse('2026-12-24T02:45:03.320Z'), x: 10163, y: -9201, z: 13303 }]);
});
test('s2232: the gap of every door from the log, and a pass only when the case has come', { skip }, async () => {
  const p = await plan(), at = (ms: string, text: string) => ({ ts: `2026-12-24T02:4${ms}Z`, text: `Global[scripts/mp/global.lua]:\t[mp] ${text}` });
  const aside = 'avatar #2 carried followers step aside: 1 to (4032,5250,14336), 0 left on the landing point (1 spots of 10 tried, navmesh not checked)';
  const homed = (r: string) => `variant c:23705:3 re-homed to ${r} as fcfb4882bdc013d61`;
  // Attempts 1 and 3 on 65b8c54f; the last line is a new phase in the same room, no door.
  const got = p.homings([at('4:32.753', aside), at('4:32.753', homed('fort frostmoth, armory')), at('8:41.206', aside), at('8:41.242', homed(CAVE)), at('9:13.493', homed(CAVE)), at('9:41.023', homed('-22,17'))]);
  assert.deepEqual(got.map((h) => [h.room, h.gap]), [['fort frostmoth, armory', 0], [CAVE, 36], ['-22,17', null]]);
  assert.deepEqual(p.simPlaces([at('8:41.206', aside)]).map(({ x, y, z }) => [x, y, z]), [[4032, 5250, 14336]]);
  const d = (gap: number | null, r: string) => ({ room: 'armory', gap, r, why: 'x' });
  assert.equal(p.overall([d(36, 'ok'), d(0, 'ok')])[0], 'ok');
  assert.match(p.overall([d(36, 'ok'), d(50, 'ok'), d(null, 'ok')])[1], /the case never came/);
  assert.equal(p.overall([d(0, 'skip'), d(50, 'ok')])[0], 'skip');
  assert.match(p.overall([d(0, 'bad'), d(50, 'ok')])[1], /frozen after 1 of 2 doors, 1 of them in one frame/);
});
test('s2232: its table is s1743\'s, and JOURNEY.md has its row', { skip }, async () => {
  const p = await plan();
  assert.deepEqual(p.STEPS.map((s) => [s.npc, s.stage]), [['falx carius', 10], ['falx carius', 20], ['saenus lusius', 30], ['saenus lusius', 40]]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2232 | ${NAME} |`));
});
test('s2232: the rooms are different, somebody unscripted stands in each, nobody hostile', { skip: skip || !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  const p = await plan(), names = p.ROOMS.map((r) => r[0]);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.length >= 16 && names.length > p.DOORS.min);
  const esm = ['Morrowind.esm', 'Bloodmoon.esm'].map((f) => readEsm(join(MW!, f), names, ['NPC_', 'CREA']));
  for (const [name, who, a, b] of p.ROOMS) {
    const { rooms, recs } = esm.find((e) => e.rooms.has(name))!, refs = rooms.get(name)!;
    assert.equal(refs.filter((r) => r.id === who).length, 1, `${who} in ${name}`);
    const rec = (id: string) => recs.get(`NPC_:${id}`) ?? recs.get(`CREA:${id}`);
    assert.ok(refs.every((r) => fightOf(rec(r.id)) < 60), `nobody hostile in ${name}`);
    const d = Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
    assert.ok(d > 350 && d < 780 && Math.abs(a[2]! - b[2]!) < 60, `${name}: ${Math.round(d)} units`);
  }
});
test('s2232: both kinds of doors, each into another room than the one before, "new" only once', { skip }, async () => {
  const p = await plan();
  for (const kind of ['mixed', 'old', 'new']) {
    const way = p.route(kind), seen = new Set<string>();
    for (const [i, [[name], fresh]] of way.entries()) {
      if (i) assert.notEqual(name, way[i - 1]![0][0], kind);
      if (kind !== 'old') assert.equal(fresh, !seen.has(name), `${kind}: ${name}`);
      seen.add(name);
    }
    assert.ok(way.length > p.DOORS.min);
  }
  assert.ok(p.route('mixed').filter(([, fresh]) => !fresh).length >= 6);
});
