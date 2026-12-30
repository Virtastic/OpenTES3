// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2212: KRISH IS KILLED AND THE CASTLE STAYS SHUT. The door from the caverns up into Castle Karstaag opens only beside him (finding 2211).
// If the trolls got him on the way, that door was shut for this character for good, and Bloodmoon's main quest ended there. He comes back after the two
// game hours of a shared story death, and goes up with them again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { krishNeeded } from '../src/phase/respawndead';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', HALL = 'solstheim, castle karstaag, banquet hall', SKAAL = '9,9', Q = 'bm_frostgiant1', KRISH = 'bm_riekling_krish_uniqu';
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId);
const own = (w: GroupWorld, f: Friend, cell = CELL) => doc(w, f)?.facts?.[cell]?.[X]?.t;
const sees = (w: GroupWorld, f: Friend, cell = CELL) => live(w, cell).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const at = (w: GroupWorld, f: Friend, stage: number, q = Q) => w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[q] = stage; }, 'soon');
/** What the page's scripts have counted: KrishCount and TrollsDead. */
const counted = (w: GroupWorld, f: Friend, krish: number, trolls: number) => w.server.playerStore.update(f.charId, (d) => { Object.assign(d.globals ??= {}, { krishcount: krish, trollsdead: trolls }); }, 'soon');
const said = (w: GroupWorld, ...fs: Friend[]) => JSON.stringify(fs.map((f) => [f.name, f.me.cellKey, doc(w, f)?.facts, doc(w, f)?.respawnDue, doc(w, f)?.escortWaits]));
/** The trolls' work: nobody's kill. */
const falls = (w: GroupWorld, cell = CELL) => w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: cell, epoch: w.server.world['authority'].currentEpoch(cell), vphase: live(w, cell)[0]!.phase, deathNo: 1, killedRecordId: KRISH });
const holds = async (w: GroupWorld, cell: string): Promise<void> => {
  w.peer.sendCellChange(cell, ...(/^-?\d+,-?\d+$/.test(cell) ? [4096, 4096, 0] as const : [0, 0, 0] as const));
  await until(() => w.server.world.holderOf(cell) !== undefined, `the simulator holds ${cell}`);
};
const REFS = (id: string) => ({ [CELL]: { 'c:50:0': { id, stages: [`${Q}:80`, `${Q}:90`] } } });
/** The simulator reads the body it is asked about, and `f` looks what is on it. */
const PACK = [{ id: 'bm riekling sword', n: 1 }, { id: 'bm_ice minion_shield1', n: 1 }];
const answers = (t: Parameters<typeof groupWorld>[0], w: GroupWorld): void => {
  let n = 0;
  const every = setInterval(() => {
    const asks = eventsOf(w.peer, 'ContainerSeedAsk');
    for (; n < asks.length; n++) w.peer.sendEvent('ContainerOpen', { ...asks[n]!, contents: PACK });
  }, 30);
  t.after(() => clearInterval(every));
};
const body = async (f: Friend): Promise<string[]> => {
  await settle(600);
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] });
  await settle(400);
  return ((eventsOf(f.c, 'ContainerState').pop()?.['items'] ?? [{ id: 'no answer' }]) as { id: string }[]).map((i) => i.id).sort();
};
/** By the player's own hand, before he walks with anybody. */
const struck = async (w: GroupWorld, f: Friend): Promise<void> => {
  w.awake(f);
  w.blow(f, 50, KRISH);
  await until(() => w.server.forks.size === 1, `${f.name} fights him: ${said(w, f)}`);
  w.copyDies(w.server.forks.all()[0]!.phase, 50, f, KRISH);
  await until(() => own(w, f) === 'dead', `${f.name} killed him: ${said(w, f)}`);
};
async function castle(t: Parameters<typeof groupWorld>[0], names: string[], stage = 75, id = KRISH): Promise<{ w: GroupWorld; fs: Friend[] }> {
  const w = await groupWorld(t, {}, REFS(id)), fs: Friend[] = [];
  for (const n of names) fs.push(await w.join(n));
  for (const f of fs) at(w, f, stage);
  if (fs.length > 1) w.party(fs[0]!, ...fs.slice(1));
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(fs[0]!.me, CELL, CELL, X), 'forked');
  await settle(300);
  return { w, fs };
}

test('killed on the way up: he stays down for two hours, comes back and follows them again, friend and leader', async (t) => {
  const { w, fs: [a, b] } = await castle(t, ['Avis', 'Brannoc']);
  falls(w);
  for (const f of [a!, b!]) { await until(() => own(w, f) === 'dead', `dead for ${f.name}: ${said(w, a!, b!)}`); at(w, f, 85); }
  await settle(2600);
  w.server.api.world.advanceTime(1.8);
  await settle(2600);
  for (const f of [a!, b!]) assert.equal(own(w, f), 'dead', 'not before the two hours');
  w.server.api.world.advanceTime(0.3);
  for (const f of [a!, b!]) await until(() => sees(w, f)?.follow !== undefined, `he walks with ${f.name}: ${said(w, a!, b!)}`, 20_000);
  assert.equal(live(w, CELL).length, 1, 'one of him');
});

test('killed up in the castle, and out again: he is back in the caverns, and comes up once more', async (t) => {
  const { w, fs: [a] } = await castle(t, ['Avis'], 80);
  const up = async (): Promise<void> => {
    const phase = live(w, CELL)[0]!.phase;
    await w.walk(a!, HALL);
    w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.server.world['authority'].currentEpoch(CELL), ref: contentRef(50), vphase: phase, toCellKey: HALL, x: -1780, y: 406, z: -769, rotZ: 0 });
    await until(() => sees(w, a!, HALL) !== undefined, `up in the hall: ${said(w, a!)}`);
  };
  await up();
  await holds(w, HALL);
  falls(w, HALL);
  await until(() => own(w, a!) === 'dead', `dead: ${said(w, a!)}`);
  at(w, a!, 85);
  await w.walk(a!, SKAAL);
  await settle(2600);
  await holds(w, CELL);
  w.server.api.world.advanceTime(2.1);
  await until(() => own(w, a!) !== 'dead' && own(w, a!, HALL) !== 'dead', `alive in both places: ${said(w, a!)}`, 20_000);
  await w.walk(a!, CELL);
  await until(() => sees(w, a!)?.follow === a!.id, `he walks with them: ${said(w, a!)}`, 20_000);
  await up();
});

test('a death from before this mend ends as well', async (t) => {
  const { w, fs: [a] } = await castle(t, ['Avis'], 74);
  falls(w);
  await until(() => own(w, a!) === 'dead', 'dead');
  w.server.playerStore.update(a!.charId, (d) => { delete d.respawnDue; delete d.escortWaits; d.journal![Q] = 85; }, 'soon');
  await until(() => doc(w, a!)?.respawnDue?.[X] !== undefined, `he is due: ${said(w, a!)}`);
  w.server.api.world.advanceTime(2.1);
  await until(() => sees(w, a!)?.follow === a!.id, `he walks with them: ${said(w, a!)}`, 20_000);
});

for (const [what, stage, wolf, id] of [['who has been up there (90)', 90, 0, KRISH], ['who has not been sent there yet (20)', 20, 0, KRISH], ['a werewolf, who had to kill him and did', 30, 50, KRISH], ['anybody else on the quest', 75, 0, 'lost pilgrim']] as const) {
  test(`he stays dead for ${what}`, async (t) => {
    const { w, fs: [a] } = await castle(t, ['Avis'], stage, id);
    if (wolf) { at(w, a!, wolf, 'bm_frostgiant2'); counted(w, a!, 1, 0); } // Dulk has spoken: krishScript counts him on the page
    falls(w);
    await until(() => own(w, a!) === 'dead', `dead: ${said(w, a!)}`);
    await settle(2600);
    w.server.api.world.advanceTime(2.1);
    await settle(4600);
    assert.equal(own(w, a!), 'dead', said(w, a!));
  });
}

test('finding 2742: which deaths of his were never counted', () => {
  for (const [one, two, count, trolls, back] of [
    [0, 50, 8, 8, true], // eight trolls, and he was dead before Dulk spoke: 70 waits for the ninth
    [0, 10, 0, 0, true], [40, 10, 3, 3, true],
    [0, 50, 9, 8, false], [0, 50, 1, 0, false], [0, 50, 6, 5, false], // counted, whatever the trolls' number
    [0, 70, 8, 8, false], [0, 100, 8, 8, false], // the siege is over
    [74, 50, 8, 8, true], [75, 50, 8, 8, false], [89, 10, 0, 0, false], // from 75 on krishScript counts nothing for the werewolf: he would come back for ever
    [0, 0, 0, 0, false], [29, 0, 0, 0, false], [30, 0, 8, 8, true], [89, 0, 8, 8, true], [90, 0, 8, 8, false], // the human's way, as before
  ] as const) assert.equal(krishNeeded(one, two, count, trolls), back, `${one} ${two} ${count} ${trolls}`);
});

test('finding 2742: a werewolf who had him dead before Dulk spoke, long ago: at the next login he is due, stands again, and stays dead once his death is counted', async (t) => {
  const w = await groupWorld(t, {}, REFS(KRISH));
  let a = await w.join('Avis');
  at(w, a, 50, 'bm_frostgiant2'); counted(w, a, 8, 8);
  w.server.playerStore.update(a.charId, (d) => { ((d.facts ??= {})[CELL] ??= {})[X] = { t: 'dead' }; delete d.respawnDue; }, 'soon'); // as the Christmas server left it
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone');
  a = await w.join('Avis', true);
  await until(() => doc(w, a)?.respawnDue?.[X] !== undefined, `due: ${said(w, a)}`);
  w.server.api.world.advanceTime(2.1);
  await until(() => own(w, a) === undefined, `he stands again: ${said(w, a)}`, 20_000);
  assert.equal(doc(w, a)?.escortWaits?.[X], undefined, 'and does not walk with a werewolf');
  await struck(w, a);
  await until(() => doc(w, a)?.respawnDue?.[X] !== undefined, 'the page has not told of its count yet');
  counted(w, a, 9, 8);
  await settle(2600);
  w.server.api.world.advanceTime(2.1);
  await until(() => doc(w, a)?.respawnDue?.[X] === undefined, `the two hours are over: ${said(w, a)}`, 20_000);
  await settle(2600);
  assert.equal(own(w, a), 'dead', `counted: he stays dead: ${said(w, a)}`);
});

test('by their own hand before he walked with them, and once more: he stands there again each time, and his things are found once', async (t) => {
  const w = await groupWorld(t, {}, REFS(KRISH)), a = await w.join('Avis');
  answers(t, w);
  at(w, a, 40);
  await struck(w, a);
  assert.deepEqual(await body(a), PACK.map((i) => i.id), 'the first body');
  for (let i = 0; i < 2; i++) {
    await settle(2600);
    w.server.api.world.advanceTime(2.1);
    await until(() => own(w, a) === undefined && w.server.forks.size === 0, `he stands again: ${said(w, a)}`, 20_000);
    assert.equal(live(w, CELL).length, 0, 'and follows nobody yet');
    await settle(600);
    await struck(w, a);
    assert.deepEqual(await body(a), [], `nothing of his on body ${i + 2}`);
  }
});

test('he walked with them twice and fell twice: his things are found once, what was laid on him is not lost, and nothing is journalled twice', async (t) => {
  const { w, fs: [a] } = await castle(t, ['Avis']);
  answers(t, w);
  falls(w);
  await until(() => own(w, a!) === 'dead', 'dead');
  at(w, a!, 85);
  assert.deepEqual(await body(a!), PACK.map((i) => i.id), 'the first body');
  w.server.playerStore.update(a!.charId, (d) => { d.followerPacks![X]!.items.push({ id: 'iron dagger', n: 1 }); }, 'soon');
  await settle(2600);
  w.server.api.world.advanceTime(2.1);
  await until(() => sees(w, a!)?.follow === a!.id, `he walks with them: ${said(w, a!)}`, 20_000);
  falls2(w);
  await until(() => own(w, a!) === 'dead', 'dead again');
  assert.deepEqual(await body(a!), ['iron dagger'], 'the second body');
  assert.equal(doc(w, a!)?.journal?.[Q], 85);
});
const falls2 = (w: GroupWorld): void => { w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.server.world['authority'].currentEpoch(CELL), vphase: live(w, CELL)[0]!.phase, deathNo: 2, killedRecordId: KRISH }); };

test('a friend not sent there yet and one who has been up there stand by, and the friend strikes the last blow: each keeps what is theirs', async (t) => {
  const { w, fs: [a, b, c] } = await castle(t, ['Avis', 'Brannoc', 'Cyra']);
  at(w, b!, 20); at(w, c!, 95);
  await settle(300);
  w.copyDies(live(w, CELL)[0]!.phase, 50, b!, KRISH);
  await until(() => own(w, a!) === 'dead', `dead for Avis: ${said(w, a!, b!, c!)}`);
  for (const f of [b!, c!]) w.server.playerStore.update(f.charId, (d) => { ((d.facts ??= {})[CELL] ??= {})[X] = { t: 'dead' }; delete d.respawnDue; }, 'soon'); // the harder case: theirs as well
  await settle(4600);
  assert.deepEqual([b!, c!].map((f) => doc(w, f)?.respawnDue), [undefined, undefined], 'nothing is due for the friends');
  w.server.api.world.advanceTime(2.1);
  await until(() => own(w, a!) !== 'dead', `he is back for Avis: ${said(w, a!, b!, c!)}`, 20_000);
  at(w, b!, 30); // sent there now
  await until(() => doc(w, b!)?.respawnDue?.[X] !== undefined, `due for Brannoc: ${said(w, a!, b!, c!)}`);
  await settle(300);
  w.server.api.world.advanceTime(2.1);
  await until(() => own(w, b!) !== 'dead', `and back for Brannoc: ${said(w, a!, b!, c!)}`, 20_000);
  assert.equal(own(w, c!), 'dead', 'and dead for Cyra, who has been up there');
});

test('a stranger kills the one everybody shares while theirs is dead: it changes nothing for them', async (t) => {
  const { w, fs: [a] } = await castle(t, ['Avis']), s = await w.join('Stranger');
  falls(w);
  await until(() => own(w, a!) === 'dead', 'dead');
  await settle(2600);
  const due = doc(w, a!)?.respawnDue?.[X]?.atH;
  assert.ok(due !== undefined, said(w, a!, s));
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: KRISH, killerPlayerId: s.id, hitters: [s.id] });
  await until(() => own(w, s) === 'dead', `dead for the stranger: ${said(w, a!, s)}`);
  await settle(2600);
  assert.equal(doc(w, a!)?.respawnDue?.[X]?.atH, due, 'and no later');
  w.server.api.world.advanceTime(2.1);
  await until(() => sees(w, a!)?.follow === a!.id, `he walks with them: ${said(w, a!, s)}`, 20_000);
  assert.equal(own(w, s), 'dead', 'the stranger, who is not on this quest, keeps the death');
});

test('a new page and a restart of the server inside the two hours: he comes back when he would have', async (t) => {
  const { w, fs: [a] } = await castle(t, ['Avis']);
  falls(w);
  await until(() => own(w, a!) === 'dead', 'dead');
  await until(() => doc(w, a!)?.respawnDue?.[X] !== undefined, 'due');
  const due = doc(w, a!)!.respawnDue![X]!.atH;
  a!.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a!.charId), 'gone');
  const b = await w.join('Avis', true);
  await settle(2600);
  assert.equal(doc(w, b)?.respawnDue?.[X]?.atH, due, `the page alone: ${said(w, b)}`);
  await w.stop();
  const w2 = await groupWorld(t, {}, REFS(KRISH), {}, w.dataDir), c = await w2.join('Avis', true);
  await settle(2600);
  assert.equal(doc(w2, c)?.respawnDue?.[X]?.atH, due, `the restart: ${said(w2, c)}`);
  assert.equal(own(w2, c), 'dead');
  w2.server.api.world.advanceTime(2.1);
  await until(() => sees(w2, c)?.follow === c.id, `he walks with them: ${said(w2, c)}`, 20_000);
});
