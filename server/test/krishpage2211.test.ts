// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2211, THE PAGE'S SIDE. krishdoor2211.test.ts shows that the server has Krish back at the castle's door. s2235 on 36aaf16f6
// (24 December, 21:54 UTC) showed that the page did not: its one body of him stood where the first walk had ended, in the hall. A page takes a
// body to another room only when told to (ActorCellChange, ObjectRelocate, `foreign` in a cell state); the poses of a copy move it within its room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { K, evs, questWorld } from './questmpworld';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', HALL = 'solstheim, castle karstaag, banquet hall', SKAAL = '9,9', Q = 'bm_frostgiant1', KRISH = 'bm_riekling_krish_uniqu';
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const sees = (w: GroupWorld, f: Friend, cell: string) => live(w, cell).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, cell));

/** Where the page has its body of him, by what it was sent: the rules of actors.lua (MP_ActorCellChange, homeUnlessFiled) and objects.lua
 *  (MP_ObjectRelocate, MP_WorldCellState). `told`: the messages that moved it. */
function bodyOf(f: Friend): { cell: string; told: string[] } {
  let cell = CELL, relocated: string | undefined;
  const told: string[] = [], isHim = (v: Body) => v['refKey'] === X || JSON.stringify(v['ref']) === JSON.stringify(contentRef(50));
  const go = (to: string, why: string): void => { cell = to; told.push(`${why} ${to === CELL ? 'home' : to === HALL ? 'hall' : to}`); };
  for (const e of f.c.inbox.events) {
    const v = e.value as Body;
    if (e.name === 'ActorCellChange' && isHim(v)) go(String(v['toCellKey']), 'crossed'); // phased: no cell state sends it home after that
    if (e.name === 'ObjectRelocate' && isHim(v)) {
      relocated = v['home'] === true ? undefined : String(v['cellKey']);
      go(v['home'] === true ? CELL : String(v['cellKey']), v['home'] === true ? 'brought' : 'relocated');
    }
    if (e.name === 'WorldCellState') {
      const at = String(v['cellKey']), foreign = (v['foreign'] ?? {}) as Record<string, unknown>;
      if (foreign[X]) { relocated = at; go(at, 'foreign'); }
      else if (relocated !== undefined && at === CELL && !JSON.stringify(v['disabled'] ?? []).includes(X)) { relocated = undefined; go(CELL, 'settled'); }
    }
  }
  return { cell, told };
}
const page = (w: GroupWorld, f: Friend): string => `${f.name} in ${f.me.cellKey}: ${JSON.stringify(bodyOf(f))}, the server has him ${sees(w, f, CELL) ? 'home' : sees(w, f, HALL) ? 'in the hall' : 'nowhere'}`;
const upstairs = async (w: GroupWorld, phase: string): Promise<void> => {
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.server.world['authority'].currentEpoch(CELL), ref: contentRef(50), vphase: phase, toCellKey: HALL, x: -1780, y: 406, z: -769, rotZ: 0 });
  await until(() => live(w, HALL).length > 0, 'he is in the hall');
};
async function castle(t: test.TestContext, names: string[]): Promise<{ w: GroupWorld; fs: Friend[]; later(ms: number): void }> {
  const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: KRISH, stages: [`${Q}:80`, `${Q}:90`] } } });
  const fs: Friend[] = [];
  for (const n of names) fs.push(await w.join(n));
  for (const f of fs) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 80; }, 'soon');
  if (fs.length > 1) w.party(fs[0]!, ...fs.slice(1));
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(fs[0]!.me, CELL, CELL, X), 'forked');
  await settle(300);
  let on = 0;
  (w.server.escorts as unknown as { deps: { now(): number } }).deps.now = () => Date.now() + on;
  return { w, fs, later: (ms) => { on += ms; } };
}
/** He walks with `f` in the caverns, for the server and on their page. */
const backAtDoor = async (w: GroupWorld, f: Friend): Promise<void> => {
  await until(() => sees(w, f, CELL)?.follow === f.id, `the server has him at the door: ${page(w, f)}`, 40_000);
  await settle(300);
  assert.equal(bodyOf(f).cell, CELL, `and the page still has him elsewhere: ${page(w, f)}`);
};

for (const first of [0, 1]) test(`2211: ${first ? 'the leader' : 'the friend'} waits at the door while he goes up with the other: their page has him back, the other's keeps him`, async (t) => {
  const { w, fs } = await castle(t, ['Avis', 'Brannoc']);
  const a = fs[first]!, b = fs[1 - first]!;
  await w.walk(a, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await until(() => bodyOf(b).cell === HALL, `the page of who waits saw him go: ${page(w, b)}`);
  await backAtDoor(w, b);
  assert.ok(sees(w, a, HALL) && bodyOf(a).cell === HALL, `and up there he stays: ${page(w, a)}`);
});

for (const first of [0, 1]) test(`2211: then ${first ? 'the leader' : 'the friend'} goes up with him as well: he stands in the hall on both pages`, async (t) => {
  const { w, fs } = await castle(t, ['Avis', 'Brannoc']);
  const a = fs[first]!, b = fs[1 - first]!;
  await w.walk(a, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await until(() => sees(w, b, CELL)?.follow === b.id, page(w, b), 40_000);
  await settle(300);
  const second = sees(w, b, CELL)!.phase;
  await w.walk(b, HALL);
  await settle(300);
  await upstairs(w, second);
  await settle(4600);
  for (const f of [a, b]) assert.ok(sees(w, f, HALL) && bodyOf(f).cell === HALL, `both have him in the hall: ${page(w, f)}`);
});

test('2211: out of the castle and back at once, a friend still up there', async (t) => {
  const { w, fs: [a, b] } = await castle(t, ['Avis', 'Brannoc']);
  for (const f of [a!, b!]) await w.walk(f, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await settle(2600);
  assert.equal(bodyOf(a!).cell, HALL, page(w, a!));
  await w.walk(a!, SKAAL);
  await settle(600);
  await w.walk(a!, CELL);
  await backAtDoor(w, a!);
  assert.ok(sees(w, b!, HALL) && bodyOf(b!).cell === HALL, `the friend up there keeps him: ${page(w, b!)}`);
});

test('2211: out of the castle and back late: he went home while they were outside', async (t) => {
  const { w, fs: [a, b], later } = await castle(t, ['Avis', 'Brannoc']);
  for (const f of [a!, b!]) await w.walk(f, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await settle(2600);
  await w.walk(a!, SKAAL);
  await settle(2600);
  later(15_000); // parted while they are away
  await settle(2600);
  later(120_000);
  await settle(2600);
  await w.walk(a!, CELL);
  await backAtDoor(w, a!);
  assert.ok(sees(w, b!, HALL) && bodyOf(b!).cell === HALL, `the friend up there keeps him: ${page(w, b!)}`);
});

for (const late of [false, true]) test(`2211: alone, out of the castle and back ${late ? 'late' : 'at once'}`, async (t) => {
  const { w, fs: [a], later } = await castle(t, ['Avis']);
  await w.walk(a!, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await settle(2600);
  await w.walk(a!, SKAAL);
  await settle(late ? 2600 : 300);
  if (late) { later(130_000); await until(() => live(w, HALL).length === 0, 'left behind'); await settle(2600); }
  await w.walk(a!, CELL);
  if (!late) { await settle(2600); later(130_000); }
  await backAtDoor(w, a!);
});

test('2211: a new login finds him at the door without a word more', async (t) => {
  const { w, fs: [a, b] } = await castle(t, ['Avis', 'Brannoc']);
  await w.walk(a!, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await until(() => sees(w, b!, CELL)?.follow === b!.id, page(w, b!), 20_000);
  b!.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.id === b!.id), 'gone');
  const again = await w.join('Brannoc', true);
  await settle(600);
  const frame = eventsIn(again, CELL).at(-1)!;
  assert.ok(!JSON.stringify(frame['disabled'] ?? []).includes(X), 'not hidden at home');
  assert.equal(bodyOf(again).cell, CELL, page(w, again)); // a fresh engine has him where the game's files put him
});
const eventsIn = (f: Friend, cell: string): Body[] => f.c.inbox.events.filter((e) => e.name === 'WorldCellState' && (e.value as Body)['cellKey'] === cell).map((e) => e.value as Body);

test('any quest that takes its move back: the page has the NPC at home; not when it is dead, hidden, or switched off in the world', async (t) => {
  const HOME = '17,4', ROOM = 'fara\'s hole in the wall', NPC = 80;
  const w = await questWorld(t, { [NPC]: 'brallion' }, { cell: ROOM });
  const a = await w.join('Ada'), c = await w.join('Cy');
  const move = async (): Promise<void> => { w.server.phaseFacts.set(a.charId, HOME, K(NPC), { t: 'moved', cell: ROOM, pos: [80, 100, 140], rot: [0, 0, 1] }); await settle(250); a.c.inbox.events.length = 0; };
  const homes = (p: typeof a) => evs(p.c, 'ObjectRelocate').filter((v) => v['home'] === true && v['cellKey'] === HOME).length;
  await move();
  w.server.phaseFacts.clear(a.charId, HOME, K(NPC));
  await settle(250);
  assert.deepEqual([homes(a), homes(c)], [1, 0], 'theirs, and nobody else\'s');
  for (const f of [{ t: 'dead' }, { t: 'disabled' }] as const) {
    await move();
    w.server.phaseFacts.set(a.charId, HOME, K(NPC), f);
    await settle(250);
    assert.equal(homes(a), 0, f.t);
  }
});
