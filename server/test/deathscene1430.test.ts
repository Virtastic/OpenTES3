// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2647 (finding 1430): A QUEST KILL WHOSE SCRIPT NEVER READ THE DEATH. OnDeath answers only when the death animation has
// ended, 2 to 4 s after the kill. Whoever had left by then never got the stage their victim's script writes. The death is now
// played again on their page when they are back, and the script decides. The page is not here: the wire is asked for the death
// (stood up, dies unmuted, hidden again), and the retail writ is played frame by frame at the end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join as pathJoin } from 'node:path';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld, type Body } from './partygroup';
import { DeathScenes } from '../src/core/deathscene';
import { WorldState } from '../src/core/worldstate';
import { MW, factsOf } from './esmfacts';
import { frame, newWorld, parse } from './scriptplay';

const FAR = '6,6', NEXT = `${Number(CELL.split(',')[0]) + 1},${CELL.split(',')[1]}`, X = 'c:50:1', SCRIPT = 'bill_mt_writ';
const REFS = { [CELL]: { 'c:50:0': { id: 'townsman', stages: ['mt_writ:90', 'mt_writ:100'] }, 'c:51:0': { id: 'passerby' } } };
const TABLES = {
  'story-kills.json': { townsman: [{ quest: 'mt_writ', index: 90, source: `script:${SCRIPT}` }, { quest: 'mt_writ', index: 100, source: `script:${SCRIPT}` }] },
  'client-local-refs.json': { [CELL]: { 'c:50:0': SCRIPT } },
};
type T = Parameters<typeof groupWorld>[0];
const quick = (t: T, show = 1500): void => {
  const was = [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] as const;
  [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] = [show, 200, 200, 100, 0];
  t.after(() => { [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] = was; });
};
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)!;
const fact = (w: GroupWorld, f: Friend) => doc(w, f)?.facts?.[CELL]?.[X]?.t;
const row = (w: GroupWorld, f: Friend) => doc(w, f)?.deathScenes?.find((s) => s.ref === X);
const isX = (b: Body) => ((b['ref'] as Body | undefined)?.['__refnum'] ?? (b['__refnum'] as Body | undefined) as Body | undefined) !== undefined
  ? JSON.stringify(b).includes('"index":50') : JSON.stringify(b).includes('50');
const deaths = (f: Friend) => eventsOf(f.c, 'ActorDeath').filter((b) => isX(b) && b['mute'] !== true).length;
const stage = async (w: GroupWorld, f: Friend, index: number, q = 'mt_writ'): Promise<void> => {
  f.c.sendEvent('JournalEntry', { questId: q, index });
  await until(() => doc(w, f).journal?.[q] === index, `${f.name} at ${index}`);
};
/** `who` fights the target alone and kills it; the server tells them of the death. */
async function kill(w: GroupWorld, who: Friend): Promise<void> {
  w.blow(who);
  await until(() => w.server.world.variants.inCell(CELL).some((v) => v.refKey === X && v.state === 'live'), 'the fight');
  await settle(200);
  const n = deaths(who);
  w.copyDies(w.server.world.variants.inCell(CELL).find((v) => v.refKey === X && v.state === 'live')!.phase, 50, who);
  await until(() => deaths(who) > n && fact(w, who) === 'dead', `${who.name} sees it die`);
}
const clear = (f: Friend) => { f.c.inbox.events.length = 0; };
async function replayed(f: Friend, what: string): Promise<void> {
  await until(() => deaths(f) === 1, what, 6000);
  const ev = f.c.inbox.events.filter((e) => (e.name === 'ObjectEnabled' || e.name === 'ActorDeath') && isX(e.value as Body));
  const died = ev.findIndex((e) => e.name === 'ActorDeath');
  assert.ok(ev.slice(0, died).some((e) => (e.value as Body)['enabled'] === true && (e.value as Body)['revive'] === true), 'stood up first');
}

for (const how of ['leaves by a door or Recall', 'closes the page', 'the server restarts'] as const) {
  test(`finding 1430: the killer ${how} before the script has read the death: it dies for them once more on their return, once`, async (t) => {
    quick(t);
    let w = await groupWorld(t, {}, REFS, TABLES);
    let a = await w.join('Avis');
    await stage(w, a, 10);
    await kill(w, a);
    if (how === 'leaves by a door or Recall') { await w.walk(a, FAR); await settle(1800); clear(a); await w.walk(a, CELL); } else {
      a.c.ws.terminate();
      await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone');
      if (how === 'the server restarts') { await w.stop(); w = await groupWorld(t, {}, REFS, TABLES, w.dataDir); } else await settle(1800);
      a = await w.join('Avis', true);
    }
    await replayed(a, 'it dies again');
    await stage(w, a, 90); // the script wrote what it would have written
    assert.equal(row(w, a)?.done, true);
    await until(() => eventsOf(a.c, 'ObjectEnabled').some((b) => isX(b) && b['enabled'] === false), 'and the body goes again');
    clear(a);
    await w.walk(a, FAR); await w.walk(a, CELL);
    await settle(1200);
    assert.equal(deaths(a), 0, 'not a third time');
    assert.equal(doc(w, a).kills?.['townsman'], 1, 'one kill');
  });
}

// The blow lands, the killer is through the door, and only then the server hears of the death: where they stand by then is no place of it.
for (const [where, cell, x, y] of [['in a house', 'some house', 0, 0], ['in a far cell', FAR, 53248, 53248]] as const) {
  test(`finding 1430: the killer is already ${where} when the death is counted: it dies for them on their return, once`, async (t) => {
    quick(t);
    const w = await groupWorld(t, {}, REFS, TABLES), a = await w.join('Avis');
    await stage(w, a, 10);
    w.blow(a);
    const live = () => w.server.world.variants.inCell(CELL).find((v) => v.refKey === X && v.state === 'live');
    await until(() => live() !== undefined, 'the fight');
    await settle(200);
    const { phase } = live()!;
    a.c.sendCellChange(cell, x, y, 0);
    await until(() => a.me.cellKey === cell, 'gone');
    w.copyDies(phase, 50, a);
    await until(() => fact(w, a) === 'dead' && row(w, a) !== undefined, 'counted');
    clear(a);
    await settle(1800);
    assert.deepEqual([deaths(a), row(w, a)!.done], [0, undefined], 'nothing is played while they are away, and it stays owed');
    a.c.sendCellChange(CELL, 4096, 4096, 0);
    await replayed(a, 'it dies again');
    await stage(w, a, 90);
    assert.equal(row(w, a)?.done, true);
    await w.walk(a, FAR); clear(a); await w.walk(a, CELL);
    await settle(1200);
    assert.equal(deaths(a), 0, 'not a second time');
    assert.equal(doc(w, a).kills?.['townsman'], 1, 'one kill');
  });
}

// OT3-3443: the neighbouring outdoor cell still sees the victim's, but nothing falls in front of somebody more than 7168 units off.
test('OT3-3443: the killer is in the next outdoor cell already when the death is counted: it stays owed, and comes when they are back', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, { ...TABLES, 'actor-homes.json': { [CELL]: { 'c:50:0': [4096, 4096] } } }), a = await w.join('Avis');
  await stage(w, a, 10);
  w.blow(a);
  const live = () => w.server.world.variants.inCell(CELL).find((v) => v.refKey === X && v.state === 'live');
  await until(() => live() !== undefined, 'the fight');
  await settle(200);
  const { phase } = live()!;
  await w.walk(a, NEXT);
  await until(() => (a.me.pose?.x ?? 0) > 12_000, 'over there');
  w.copyDies(phase, 50, a);
  await until(() => fact(w, a) === 'dead' && row(w, a) !== undefined, 'counted');
  await settle(1800);
  assert.deepEqual([row(w, a)!.at, row(w, a)!.done], [undefined, undefined], 'no place of it, and not read');
  await w.walk(a, FAR); await settle(300); clear(a);
  await w.walk(a, CELL);
  await replayed(a, 'it dies again');
  await stage(w, a, 90);
  assert.equal(row(w, a)?.done, true);
});

test('OT3-3443: a death without a place is not spent on somebody at the other end of the cell', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, { ...TABLES, 'actor-homes.json': { [CELL]: { 'c:50:0': [100, 100] } } }), a = await w.join('Avis');
  await stage(w, a, 10);
  await w.walk(a, FAR);
  w.server.playerStore.update(a.charId, (d) => { ((d.facts ??= {})[CELL] ??= {})[X] = { t: 'dead' }; d.deathScenes = [{ cell: CELL, ref: X, rec: 'townsman' }]; });
  clear(a);
  a.c.sendCellChange(CELL, 8100, 8100, 0);
  await until(() => a.me.cellKey === CELL && (a.me.pose?.x ?? 0) > 8000 && (a.me.pose?.x ?? 0) < 8192, 'in the far corner');
  await settle(2500);
  assert.deepEqual([deaths(a), row(w, a)!.done], [0, undefined]);
  a.me.pose = { ...a.me.pose!, x: 3000, y: 3000 };
  await replayed(a, 'near enough');
});

test('OT3-3443: it fell far from its own place in the same cell: the page that saw it has the body there, a new page at its own place', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, { ...TABLES, 'actor-homes.json': { [CELL]: { 'c:50:0': [100, 100] } } });
  let a = await w.join('Avis');
  await stage(w, a, 10);
  const corner = async () => { a.c.sendCellChange(CELL, 7000, 7000, 0); await until(() => a.me.cellKey === CELL && a.me.pose?.x === 7000, 'in the corner'); };
  await corner();
  await kill(w, a);
  assert.deepEqual(row(w, a)!.at, { x: 7000, y: 7000 });
  await w.walk(a, FAR); await settle(300); clear(a);
  await corner();
  await replayed(a, 'where it fell');
  a.c.ws.terminate();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone');
  await settle(300);
  assert.notEqual(row(w, a)?.done, true, 'left again before it was read'); // their record may be out of memory by now
  a = await w.join('Avis', true);
  await corner(); clear(a);
  await settle(1500);
  assert.equal(deaths(a), 0, 'too far from its own place');
  a.me.pose = { ...a.me.pose!, x: 3000, y: 3000 };
  await replayed(a, 'beside its own place');
});

for (const s of [{}, { stages: true }]) test(`OT3-3443: back by the door the page reads the death it kept by itself and says so a moment later: nothing is played${s.stages ? ' (a stage)' : ' (a count)'}`, async (t) => {
  quick(t);
  DeathScenes.OWN_READ_MS = 2000;
  const w = await groupWorld(t, {}, s.stages ? REFS : REFS2, s.stages ? TABLES : COUNTS), a = await w.join('Avis');
  if (s.stages) await stage(w, a, 10);
  await kill(w, a);
  await w.walk(a, FAR); await settle(300); clear(a);
  await w.walk(a, CELL);
  await settle(900);
  if (s.stages) await stage(w, a, 90); else a.c.sendEvent('GlobalVarUpdate', { name: 'TrollsDead', value: 1 });
  await until(() => row(w, a)?.done === true, 'read');
  await settle(2500);
  assert.equal(deaths(a), 0);
});

test('finding 1430: a death watched to its end, or whose stage has arrived, is not played again', async (t) => {
  quick(t, 600);
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await kill(w, a); // no writ: the script reads it and writes nothing
  await until(() => row(w, a)?.done === true, 'seen');
  WorldState.DEATH_SHOW_MS = 5000;
  await stage(w, b, 10);
  await kill(w, b);
  await stage(w, b, 100);
  assert.equal(row(w, b)?.done, true);
  for (const f of [a, b]) { await w.walk(f, FAR); clear(f); await w.walk(f, CELL); }
  await settle(1500);
  assert.deepEqual([deaths(a), deaths(b)], [0, 0]);
});

test('finding 1430: a friend in the party who has the death too gets it on their own return; a stranger never', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), s = await w.join('Dorn');
  w.party(a, b);
  for (const f of [a, b, s]) await stage(w, f, 10);
  await kill(w, a);
  await until(() => row(w, b) !== undefined, 'the friend has it too');
  assert.equal(row(w, s), undefined);
  for (const f of [a, b, s]) await w.walk(f, FAR);
  await settle(1800);
  for (const f of [a, b, s]) clear(f);
  for (const f of [b, s]) await w.walk(f, CELL);
  await replayed(b, 'for the friend');
  await settle(1000);
  assert.equal(deaths(s), 0);
  assert.notEqual(fact(w, s), 'dead');
});

// The writ on Navil in a whole career: the friend stands beside the kill, has no writ, and takes one only afterwards.
for (const how of ['by a door', 'by closing the page'] as const) {
  test(`finding 1430: a friend who had no writ at the kill, left ${how} and took it only then, is owed the death as well, once`, async (t) => {
    quick(t);
    const w = await groupWorld(t, {}, REFS, TABLES);
    const a = await w.join('Avis');
    let b = await w.join('Brannoc');
    w.party(a, b);
    await stage(w, a, 10);
    await kill(w, a);
    await until(() => row(w, b) !== undefined, 'noted on the friend');
    assert.equal(doc(w, b).journal?.['mt_writ'], undefined, 'who has no writ');
    if (how === 'by a door') await w.walk(b, FAR); else {
      b.c.ws.terminate();
      await until(() => !w.server.roster.inWorld().some((p) => p.charId === b.charId), 'gone');
    }
    await stage(w, a, 90);
    await w.walk(a, FAR);
    await settle(1800);
    if (how === 'by closing the page') { b = await w.join('Brannoc', true); await w.walk(b, FAR); }
    assert.equal(row(w, b)?.done, undefined, 'still owed: the friend was gone too soon');
    await stage(w, b, 10);
    clear(b);
    await w.walk(b, CELL);
    await replayed(b, 'it dies for the friend');
    await stage(w, b, 90);
    assert.equal(row(w, b)?.done, true);
    await w.walk(b, FAR); clear(b); await w.walk(b, CELL);
    await settle(1200);
    assert.equal(deaths(b), 0, 'not twice');
  });
}

test('finding 1430: back while a friend still fights the second one: played as soon as that fight is over', async (t) => {
  quick(t);
  const refs = { [CELL]: { ...REFS[CELL], 'c:51:0': { id: 'passerby', stages: ['mt_writ:5'] } } };
  const w = await groupWorld(t, {}, refs, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  for (const f of [a, b]) await stage(w, f, 10);
  w.blow(a);
  w.blow(a, 51, 'passerby');
  const live = () => w.server.world.variants.inCell(CELL).filter((v) => v.state === 'live');
  await until(() => live().length === 2, 'the fight with both');
  await settle(300);
  w.copyDies(live().find((v) => v.refKey === X)!.phase, 50, a);
  await until(() => row(w, a) !== undefined, 'owed');
  await w.walk(a, FAR);
  await settle(1800);
  clear(a);
  await w.walk(a, CELL);
  await settle(1500);
  assert.deepEqual([deaths(a), row(w, a)?.done], [0, undefined], 'not in the middle of the fight, and not given up');
  w.copyDies(live().find((v) => v.refKey === 'c:51:1')!.phase, 51, b, 'passerby');
  await until(() => deaths(a) === 1, 'after the fight', 6000);
});

test('finding 1430: a member gets it while the leader, for whom it is dead too, stays in the cell', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(b, a); // Brannoc leads
  for (const f of [a, b]) await stage(w, f, 10);
  await kill(w, a);
  await until(() => fact(w, b) === 'dead', 'dead for the leader');
  await w.walk(a, FAR);
  await settle(1800);
  clear(a);
  await w.walk(a, CELL);
  await replayed(a, 'for the member');
});

test('finding 1430: two deaths owed in one cell are played one after the other, and a body that stands up gets nobody to fight', async (t) => {
  quick(t);
  const Y = 'c:51:1';
  const refs = { [CELL]: { ...REFS[CELL], 'c:51:0': { id: 'other', stages: ['mt_other:90'] } } };
  const w = await groupWorld(t, {}, refs, { ...TABLES,
    'story-kills.json': { ...TABLES['story-kills.json'], other: [{ quest: 'mt_other', index: 90, source: 'script:bill_mt_other' }] },
    'client-local-refs.json': { [CELL]: { 'c:50:0': SCRIPT, 'c:51:0': 'bill_mt_other' } } });
  const a = await w.join('Avis');
  for (const q of ['mt_writ', 'mt_other']) await stage(w, a, 10, q);
  w.server.playerStore.update(a.charId, (d) => {
    (d.facts ??= {})[CELL] = { [X]: { t: 'dead' }, [Y]: { t: 'dead' } };
    d.kills = { townsman: 1, other: 1 };
  });
  await w.walk(a, FAR);
  clear(a);
  w.peer.inbox.events.length = 0;
  await w.walk(a, CELL);
  const all = () => a.c.inbox.events.filter((e) => e.name === 'ActorDeath' && (e.value as Body)['mute'] !== true).length;
  await until(() => all() === 1, 'the first', 6000);
  for (const i of [50, 51]) a.c.sendEvent('ScriptOrder', { ref: contentRef(i), cellKey: CELL, kind: 'combat', args: { on: true, target: a.id }, script: i === 50 ? SCRIPT : 'bill_mt_other' });
  await settle(900);
  assert.equal(all(), 1, 'the second waits');
  assert.equal(eventsOf(w.peer, 'ScriptOrder').length, 0, 'an order of somebody dead for them goes nowhere');
  await until(() => all() === 2, 'the second', 6000);
});

test('finding 1430: a leader for whom it is alive stays: it waits, over a logout too, and comes when the leader has gone', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, TABLES);
  let a = await w.join('Avis');
  const b = await w.join('Brannoc');
  await stage(w, a, 10);
  await w.walk(b, FAR);
  await kill(w, a); // b has no part in it
  await w.walk(a, FAR);
  await settle(1800);
  w.party(b, a);
  await w.walk(b, CELL);
  clear(a);
  await w.walk(a, CELL);
  await settle(1500);
  assert.deepEqual([deaths(a), row(w, a)?.done], [0, undefined], 'Brannoc\'s world, where he lives');
  a.c.ws.terminate();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone');
  a = await w.join('Avis', true);
  await settle(1000);
  assert.equal(row(w, a)?.done, undefined, 'still owed');
  await w.walk(b, FAR);
  await until(() => deaths(a) === 1, 'when Brannoc has left', 8000);
});

test('finding 1430: a stage that came by a friend meanwhile ends it: nothing is played', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis');
  await stage(w, a, 10);
  await kill(w, a);
  await w.walk(a, FAR);
  await settle(300);
  w.server.playerStore.update(a.charId, (d) => { d.journal!['mt_writ'] = 100; });
  clear(a);
  await w.walk(a, CELL);
  await settle(1500);
  assert.equal(deaths(a), 0);
  assert.equal(row(w, a)?.done, true);
});

test('finding 1430: characters stuck from before: their own counted kill, the quest under way below its stages, once', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, TABLES);
  const names = ['Avis', 'Brannoc', 'Cyra', 'Dorn'];
  const [a, uncounted, notBegun, past] = await Promise.all(names.map((n) => w.join(n))) as [Friend, Friend, Friend, Friend];
  for (const f of [a, uncounted]) await stage(w, f, 10);
  await stage(w, past, 100);
  for (const f of [a, uncounted, notBegun, past]) {
    w.server.playerStore.update(f.charId, (d) => {
      ((d.facts ??= {})[CELL] ??= {})[X] = { t: 'dead' };
      if (f !== uncounted) d.kills = { townsman: 1 };
    });
    await w.walk(f, FAR); clear(f); await w.walk(f, CELL);
  }
  await replayed(a, 'the stuck one');
  await settle(2000);
  assert.deepEqual([uncounted, notBegun, past].map(deaths), [0, 0, 0], 'somebody else\'s death, no quest, a quest that is past it');
  clear(a);
  await w.walk(a, FAR); await w.walk(a, CELL);
  await settle(1500);
  assert.equal(deaths(a), 0, 'once');
});

test('finding 1553: a death the login repair owes (its script writes the stage by a count) is played once, until its stage has come', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, TABLES);
  const [a, has] = await Promise.all(['Avis', 'Brannoc'].map((n) => w.join(n))) as [Friend, Friend];
  await stage(w, a, 85, 'tr_assassins');
  await stage(w, has, 90, 'tr_assassins');
  for (const f of [a, has]) {
    w.server.playerStore.update(f.charId, (d) => {
      ((d.facts ??= {})[CELL] ??= {})[X] = { t: 'dead' };
      d.deathScenes = [{ cell: CELL, ref: X, rec: 'passerby', to: ['tr_assassins', 90] }]; // no stage of this record is in the tables
    });
    await w.walk(f, FAR); clear(f); await w.walk(f, CELL);
  }
  await replayed(a, 'the owed death');
  await stage(w, a, 90, 'tr_assassins');
  await until(() => row(w, a)?.done === true && row(w, has)?.done === true, 'both are settled');
  assert.deepEqual(row(w, a)!.to, ['tr_assassins', 90], 'the repair sees that it was played');
  assert.equal(deaths(has), 0, 'who has the stage is owed nothing');
  clear(a);
  await w.walk(a, FAR); await w.walk(a, CELL);
  await settle(1500);
  assert.equal(deaths(a), 0, 'once');
});

// Finding 1554: Lord Dregas Volar's script moves and pays his killer, Karstaag's trolls and the Skaal hunters' trackers count: no stage.
const COUNTS = { 'script-classes.json': { troll: { run: 'client', attachedTo: ['townsman'], analysis: { onDeath: true, globalsRead: ['trollsdead'], globalsWritten: ['trollsdead'] } } } };
const REFS2 = { [CELL]: { 'c:50:0': { id: 'townsman' } } };
test('finding 1554: a death whose script writes no stage but a count: left too soon it is played again, once', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS2, COUNTS), a = await w.join('Avis');
  await kill(w, a);
  assert.equal(row(w, a)?.fx, true, 'noted');
  await w.walk(a, FAR); await settle(300); clear(a);
  await w.walk(a, CELL);
  await replayed(a, 'the uncounted one');
  a.c.sendEvent('GlobalVarUpdate', { name: 'TrollsDead', value: 1 });
  await until(() => row(w, a)?.done === true, 'counted');
  clear(a);
  await w.walk(a, FAR); await w.walk(a, CELL);
  await settle(1500);
  assert.equal(deaths(a), 0, 'once');
});
// The ledger alone: which deaths a report closes. A troll's script writes two counts; a hunter's `huntercount` is written by whoever
// places the next one too, and the content table does not count that one as a death's word.
function ledger(does: (rec: string, what: string) => boolean, debts: { cell: string; ref: string; rec: string }[] = []) {
  const doc: { deathScenes?: { ref: string; done?: true }[] } = {}, owed: string[] = [], late: (() => void)[] = [];
  let here = true;
  const line = { quiet: 0, up: true, menu: false }, played: string[] = [];
  const d = new DeathScenes<{ id: number; charId: string }>({ doc: () => doc as never, update: (_c, fn) => fn(doc as never), sees: () => here, silentFor: () => line.quiet, inMenu: () => line.menu, near: () => true, at: () => undefined,
    debts: () => debts, stagesOf: () => undefined, doesMore: () => true, does: (rec, _k, what) => does(rec, what.toLowerCase()), owe: (_c, ref, on) => { owed.push(`${on ? '+' : '-'}${ref}`); }, deadIn: () => [], finished: () => false,
    dead: () => true, play: (_p, _c, ref) => { played.push(ref); return true; }, schedule: (fn) => { late.push(fn); }, showMs: () => 8000 });
  return { d, p: { id: 1, charId: 'x' }, owed, open: () => (doc.deathScenes ?? []).filter((s) => !s.done).map((s) => s.ref), leave: () => { here = false; for (const f of late.splice(0)) f(); },
    line, played, wait: (s: number) => { for (let i = 0; i < s * 1000 / DeathScenes.TICK_MS; i++) { line.quiet = line.up ? 0 : line.quiet + DeathScenes.TICK_MS; for (const f of late.splice(0)) f(); } } };
}
const TROLL = (_r: string, w: string): boolean => w === 'trollsdead' || w === 'krishcount';
test('finding 1554: two deaths in one report, and two counts for one death', () => {
  const l = ledger(TROLL);
  for (const r of ['t1', 't2', 't3']) l.d.onDeath(l.p, 'c', r, 'troll');
  l.d.onEffect('x', 'global', 'TrollsDead', 2);
  assert.deepEqual(l.open(), ['t3'], 'an area spell: one report of 2');
  l.d.onEffect('x', 'global', 'krishcount', 2);
  assert.deepEqual(l.open(), ['t3'], 'the same two, in their other count');
  l.d.onEffect('x', 'global', 'trollsdead', 1);
  assert.deepEqual(l.open(), []);
});
test('finding 1554: a report is first for the death on the screen, then for one that was left behind', () => {
  const l = ledger(TROLL);
  l.d.onDeath(l.p, 'c', 't1', 'troll');
  l.leave();
  l.d.onDeath(l.p, 'c', 't2', 'troll');
  l.d.onEffect('x', 'global', 'trollsdead', 1);
  assert.deepEqual(l.open(), ['t1']);
  l.d.onEffect('x', 'global', 'trollsdead', 1);
  assert.deepEqual(l.open(), [], 'the report the last session could not send');
});
test('finding 1555: two hunters in one report; one left uncounted is owed; the late report takes the debt back', () => {
  const l = ledger((_r, w) => w === 'huntersdead');
  for (const r of ['h1', 'h2', 'h3', 'h4']) l.d.onSpawnDeath(l.p, 'c', r, 'skaal_hunter');
  l.d.onEffect('x', 'global', 'huntersdead', 2);
  l.d.onEffect('x', 'global', 'huntercount', 2); // the same two
  assert.deepEqual(['h1', 'h2', 'h3', 'h4'].map((r) => l.d.spawnUncounted(r)), [false, false, true, true]);
  l.leave();
  assert.deepEqual(l.owed, ['+h3', '+h4']);
  l.d.onEffect('x', 'global', 'huntersdead', 1);
  assert.deepEqual([l.owed, l.d.spawnUncounted('h4')], [['+h3', '+h4', '-h3'], true]);
});

for (const [after, ends] of [[0, 'played again'], [2, 'played again'], [6, 'seen']] as const) test(`finding 2595: the line falls silent ${after} s after a death: ${ends}`, () => {
  const l = ledger(TROLL);
  l.d.onDeath(l.p, 'c', 't1', 'troll');
  l.wait(after);
  l.line.up = false;
  l.wait(30);
  assert.deepEqual([l.open(), l.played], ends === 'seen' ? [[], []] : [['t1'], []], 'nothing is played on a line that is silent');
  if (ends === 'seen') return;
  l.line.up = true;
  l.wait(2);
  assert.deepEqual([l.open(), l.played], [['t1'], ['t1']], 'it speaks again');
  l.wait(9);
  assert.deepEqual([l.open(), l.played], [[], ['t1']], 'once, and seen this time');
});
for (const how of ['ends', 'comes back', 'is heard all the time'] as const) test(`finding 2595: a hunter falls, and the line ${how}`, () => {
  const l = ledger((_r, w) => w === 'huntersdead');
  l.d.onSpawnDeath(l.p, 'c', 'h1', 'skaal_hunter');
  l.line.up = how === 'is heard all the time';
  l.wait(20);
  if (how === 'comes back') {
    l.line.up = true;
    l.wait(4);
    assert.equal(l.d.spawnUncounted('h1'), true, 'the page has only just been told');
    l.wait(5);
  }
  l.leave();
  assert.deepEqual([l.owed, l.d.spawnUncounted('h1')], how === 'ends' ? [['+h1'], true] : [[], false]);
});
for (const how of ['silent', 'heard'] as const) test(`finding 2595: it falls while the killer's page is ${how}, and the page is closed`, async (t) => {
  quick(t, 600);
  const was = [DeathScenes.SPEAKS_MS, DeathScenes.SILENT_MS] as const;
  t.after(() => { [DeathScenes.SPEAKS_MS, DeathScenes.SILENT_MS] = was; });
  const w = await groupWorld(t, {}, REFS, TABLES);
  let a = await w.join('Avis');
  await stage(w, a, 10);
  if (how === 'heard') { const f = a, ping = setInterval(() => { if (!f.c.isClosed) f.c.sendJson({ t: 'SessionPing', clientTime: 1 }); }, 50); t.after(() => clearInterval(ping)); }
  [DeathScenes.SPEAKS_MS, DeathScenes.SILENT_MS] = [300, 600];
  await kill(w, a);
  if (how === 'heard') await until(() => row(w, a)?.done === true, 'seen'); else await settle(2000);
  assert.equal(row(w, a)!.done, how === 'heard' ? true : undefined);
  a.c.ws.terminate();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone');
  [DeathScenes.SPEAKS_MS, DeathScenes.SILENT_MS] = was;
  a = await w.join('Avis', true);
  if (how === 'heard') { await settle(1500); assert.equal(deaths(a), 0, 'it was on their screen to its end'); return; }
  await replayed(a, 'it dies for them on their return');
  await stage(w, a, 90);
  assert.equal(row(w, a)!.done, true);
});

test('finding 1555: the server restarted with a hunter owed: the late report still takes the debt back', () => {
  const l = ledger((_r, w) => w === 'huntersdead', [{ cell: 'c', ref: 'h9', rec: 'skaal_hunter' }]);
  l.d.onEffect('x', 'global', 'huntersdead', 1);
  assert.deepEqual([l.owed, l.d.spawnUncounted('h9')], [['-h9'], false]);
});

test('finding 1554: two trolls fall in one report (TrollsDead 0 to 2): neither is played again', async (t) => {
  quick(t, 60_000);
  const refs = { [CELL]: { 'c:50:0': { id: 'townsman' }, 'c:51:0': { id: 'townsman' } } };
  const w = await groupWorld(t, {}, refs, COUNTS), a = await w.join('Avis');
  await kill(w, a);
  w.server.playerStore.update(a.charId, (d) => { ((d.facts ??= {})[CELL] ??= {})['c:51:1'] = { t: 'dead' }; d.deathScenes = [...d.deathScenes!, { cell: CELL, ref: 'c:51:1', rec: 'townsman', fx: true }]; });
  a.c.sendEvent('GlobalVarUpdate', { name: 'trollsdead', value: 2 });
  await until(() => doc(w, a).deathScenes?.every((s) => s.done === true) === true, 'both are closed');
  await w.walk(a, FAR); clear(a); await w.walk(a, CELL);
  await settle(1500);
  assert.equal(eventsOf(a.c, 'ActorDeath').filter((b) => b['mute'] !== true).length, 0, 'nine would be too many for Krish');
});
const count = (f: Friend, value: number): void => f.c.sendEvent('GlobalVarUpdate', { name: 'trollsdead', value });
for (const counted of [true, false]) test(`finding 1554: the server restarts between the kill and the report, and the page ${counted ? 'had counted it: its late report is enough' : 'had not: it is played once'}`, async (t) => {
  quick(t);
  let w = await groupWorld(t, {}, REFS2, COUNTS), a = await w.join('Avis');
  await kill(w, a);
  a.c.ws.terminate();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone');
  await w.stop();
  WorldState.UNSENT_MS = 2500;
  w = await groupWorld(t, {}, REFS2, COUNTS, w.dataDir);
  a = await w.join('Avis', true);
  assert.equal(row(w, a)?.done, undefined, 'kept over the restart');
  if (counted) { count(a, 1); await until(() => row(w, a)?.done === true, 'the outbox said it'); }
  await settle(1200);
  assert.equal(deaths(a), 0, 'nothing is played while a report may still come');
  if (!counted) { await replayed(a, 'nobody had counted it'); count(a, 1); await until(() => row(w, a)?.done === true, 'counted now'); }
  await settle(3000);
  assert.equal(deaths(a), counted ? 0 : 1);
});
test('finding 1554: a friend\'s kill that counts for you does not close the one you left behind', async (t) => {
  quick(t, 60_000);
  const w = await groupWorld(t, {}, REFS2, COUNTS), a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.party(a, b);
  const left = (): boolean | undefined => doc(w, a).deathScenes!.find((s) => s.ref === 'c:51:1')!.done;
  w.server.playerStore.update(a.charId, (d) => { ((d.facts ??= {})[CELL] ??= {})['c:51:1'] = { t: 'dead' }; d.deathScenes = [{ cell: CELL, ref: 'c:51:1', rec: 'townsman', fx: true }]; });
  await kill(w, b);
  await until(() => row(w, a) !== undefined && row(w, b) !== undefined, 'it is on both counts');
  count(a, 1);
  await until(() => row(w, a)?.done === true, 'the friend\'s kill is counted');
  assert.deepEqual([left(), row(w, b)?.done], [undefined, undefined], 'mine is still open, and my report says nothing of theirs');
  count(b, 1);
  await until(() => row(w, b)?.done === true, 'theirs');
  assert.equal(left(), undefined);
});
test('finding 1554: the count came before they left: nothing is played again', async (t) => {
  quick(t, 60_000);
  const w = await groupWorld(t, {}, REFS2, COUNTS), a = await w.join('Avis');
  await kill(w, a);
  a.c.sendEvent('GlobalVarUpdate', { name: 'gamehourish', value: 3 });
  await settle(200);
  assert.equal(row(w, a)?.done, undefined, 'another global says nothing');
  a.c.sendEvent('GlobalVarUpdate', { name: 'trollsdead', value: 1 });
  await until(() => row(w, a)?.done === true, 'counted');
  await w.walk(a, FAR); clear(a); await w.walk(a, CELL);
  await settle(1500);
  assert.equal(deaths(a), 0);
});

test('finding 1430: stuck from before, where the script only notes the deed (Bedal Alen): the quest it serves is under way', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, { ...TABLES, 'story-kills.json': { townsman: [{ quest: 'tr08', index: 170, source: 'info:conspiracy:1' },
    { quest: 'tr08_alen_a', index: 1, source: `script:${SCRIPT}` }, { quest: 'tr08_alen_a', index: 5, source: `script:${SCRIPT}` }] } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await stage(w, a, 70, 'tr08');
  for (const f of [a, b]) {
    w.server.playerStore.update(f.charId, (d) => { ((d.facts ??= {})[CELL] ??= {})[X] = { t: 'dead' }; d.kills = { townsman: 1 }; });
    await w.walk(f, FAR); clear(f); await w.walk(f, CELL);
  }
  await replayed(a, 'his script may note it now');
  await settle(1000);
  assert.equal(deaths(b), 0, 'who was never sent there');
});

test('finding 1430: the retail writ judges by itself: seen, unseen, no writ; read late it says what the original says late', { skip: MW === undefined && 'no retail data' }, async () => {
  const scripts = (await factsOf(pathJoin(MW!, 'Tribunal.esm'))).scripts;
  const writ = parse('writalen', scripts.get('writalen')!);
  const run = (journal: number, crimeBefore: number, crimeAfter: number, away: boolean) => {
    const w = newWorld(), own = new Map<string, number>();
    w.journal.set('tr08_hlaalu', journal);
    w.inputs.set('getpccrimelevel', crimeBefore); w.entered = true;
    frame(writ, own, w);
    w.entered = false; w.inputs.set('getpccrimelevel', crimeAfter);
    if (away) { w.entered = true; frame(writ, own, w); w.entered = false; } // back in the cell, before the replayed death
    w.events.add('ondeath');
    frame(writ, own, w);
    return w.journal.get('tr08_hlaalu_alen_a');
  };
  assert.deepEqual([run(70, 0, 1000, false), run(70, 0, 0, false), run(60, 0, 1000, false)], [1, 5, undefined]);
  assert.deepEqual([run(70, 0, 1000, true), run(70, 0, 0, true), run(60, 0, 1000, true)], [5, 5, undefined], 'CellChanged takes the crime level anew: the original reads "unseen" on the return as well');
});

// Finding 2663: 61 scripts do nothing while a menu is open; the page keeps the death for them until it closes.
for (const how of ['the page closes with the window still open', 'the window closes and the page stays', 'the page goes a moment after the window'] as const) test(`finding 2663: a death behind an open window: ${how}`, () => {
  const l = ledger(TROLL);
  l.line.menu = true;
  l.d.onDeath(l.p, 'c', 't1', 'troll');
  l.wait(120);
  assert.deepEqual(l.open(), ['t1'], 'nothing has read it yet');
  if (how !== 'the page closes with the window still open') { l.line.menu = false; l.wait(how === 'the window closes and the page stays' ? 9 : 2); }
  l.leave();
  assert.deepEqual([l.open(), l.played], how === 'the window closes and the page stays' ? [[], []] : [['t1'], []]);
});
test('finding 2663: what the script writes behind the window strikes the death off at once', () => {
  const l = ledger(TROLL);
  l.line.menu = true;
  l.d.onDeath(l.p, 'c', 't1', 'troll');
  l.wait(20);
  l.d.onEffect('x', 'global', 'trollsdead', 1);
  assert.deepEqual(l.open(), []);
});
test('finding 2663: a window that stays open for three hours holds the death, and once the count has come nothing is owed or played', () => {
  const l = ledger(TROLL);
  l.line.menu = true;
  l.d.onDeath(l.p, 'c', 't1', 'troll');
  l.wait(3 * 3600);
  assert.deepEqual(l.open(), ['t1']);
  l.line.menu = false;
  l.d.onEffect('x', 'global', 'trollsdead', 1);
  l.d.onArrive(l.p, 'c');
  l.wait(60);
  assert.deepEqual([l.open(), l.played], [[], []]);
});
test('finding 2663: a counted hunter falls behind an open window', (t) => {
  const was = DeathScenes.KEEP_MS;
  t.after(() => { DeathScenes.KEEP_MS = was; });
  DeathScenes.KEEP_MS = -1; // each is long past by the clock when the next one falls
  const l = ledger((_r, w) => w === 'huntersdead');
  l.line.menu = true;
  for (const r of ['h1', 'h2']) { l.d.onSpawnDeath(l.p, 'c', r, 'skaal_hunter'); l.wait(60); }
  l.d.onEffect('x', 'global', 'huntersdead', 1);
  assert.deepEqual(['h1', 'h2'].map((r) => l.d.spawnUncounted(r)), [false, true], 'the report finds the first, who is not forgotten');
  l.leave();
  assert.deepEqual(l.owed, ['+h2']);
});
for (const [open, writes] of [[true, true], [true, false], [false, true]]) test(`finding 2663: the target falls ${open ? 'behind an open pack' : 'after the pack was closed'}, and the page is closed${writes ? '' : '; its script has nothing to write'}`, async (t) => {
  quick(t, 600);
  const w = await groupWorld(t, {}, REFS, TABLES);
  let a = await w.join('Avis');
  await stage(w, a, 10);
  a.c.sendEvent('UiBusy', { busy: true });
  if (!open) a.c.sendEvent('UiBusy', { busy: false });
  await kill(w, a);
  if (open) await settle(1500); else await until(() => row(w, a)?.done === true, 'seen');
  assert.equal(row(w, a)!.done, open ? undefined : true);
  a.c.ws.terminate();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone');
  a = await w.join('Avis', true);
  if (!open) { await settle(1500); assert.equal(deaths(a), 0, 'it was on their screen'); return; }
  await replayed(a, 'it dies for them on their return');
  if (writes) await stage(w, a, 90);
  await until(() => row(w, a)?.done === true, 'read, or seen to its end without a window');
  for (let n = 0; n < 2; n++) {
    a.c.ws.terminate();
    await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone again');
    a = await w.join('Avis', true);
    await settle(1500);
    assert.equal(deaths(a), 0, `login ${n + 2}: not once more`);
  }
});
