// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2212 and 2450 TOGETHER: Krish is one of those who attack on sight and are talked to. The one everybody shares is killed: by somebody
// alone, by a friend beside the leader, with a stranger waiting for him, over a new page and a restart; with the script classes on and off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld, type Body } from './partygroup';

const KEY = 'c:50:1', KRISH = 'bm_riekling_krish_uniqu', Q = 'bm_frostgiant1';
const REFS = { [CELL]: { 'c:50:0': { id: KRISH, stages: [`${Q}:80`, `${Q}:90`] } } };
const TABLES = { 'story-talk.json': { [KRISH]: [[Q, 30, 74]] } };
type T = Parameters<typeof groupWorld>[0];

async function scene(t: T, scriptClasses: boolean, again?: string) {
  const was = WorldState.WANTED_RISE_MS;
  WorldState.WANTED_RISE_MS = 500;
  t.after(() => { WorldState.WANTED_RISE_MS = was; });
  const w = await groupWorld(t, { sharing: { scriptClasses } }, REFS, TABLES, again);
  w.server.world.peerHolds = (ck) => ck === CELL;
  let no = again ? 100 : 0, stood = 0;
  const standing = setInterval(() => {
    const asks = eventsOf(w.peer, 'ActorRevive');
    for (; stood < asks.length; stood++) w.peer.sendEvent('ActorRevive', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch });
  }, 50);
  t.after(() => clearInterval(standing));
  const row = () => (w.server.world as unknown as { cells: { getCached(c: string): { actorDeaths?: Body } | undefined } }).cells.getCached(CELL)?.actorDeaths?.[KEY];
  return { w, row,
    kill: async (by: Friend) => {
      await settle(300);
      await until(() => stood === eventsOf(w.peer, 'ActorRevive').length, 'up');
      await settle(100);
      assert.equal(row(), undefined, 'he stands before he falls');
      w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, deathNo: ++no, killedRecordId: KRISH, killerPlayerId: by.id, hitters: [by.id], x: 4096, y: 4096, z: 0, rotZ: 0 });
      await until(() => row() !== undefined, 'he fell');
      w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [{ id: 'iron dagger', n: 1 }] });
      await settle(300);
    },
    quest: async (f: Friend, index: number) => { f.c.sendEvent('JournalEntry', { questId: Q, index }); await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[Q] === index, `${f.name} at ${index}`); },
    stands: (f: Friend) => row() === undefined && w.server.world.refPresentFor(f.me, CELL, KEY) && fact(w, f) !== 'dead' };
}
const fact = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[KEY]?.t;
let op = 0;
const take = async (f: Friend): Promise<number> => {
  const opId = ++op;
  f.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: CELL, opId, op: 'take', itemId: 'iron dagger', n: 1 });
  return ((await f.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok ? 1 : 0;
};
const say = (w: GroupWorld, ...fs: Friend[]) => JSON.stringify(fs.map((f) => [f.name, fact(w, f), w.server.playerStore.getCached(f.charId)?.respawnDue, w.server.playerStore.getCached(f.charId)?.stoodUp]));

for (const classes of [true, false]) {
  const on = `script classes ${classes ? 'on' : 'off'}`;
  test(`alone, three times: down for two hours each time, his things once (${on})`, async (t) => {
    const s = await scene(t, classes), { w } = s, a = await w.join('Avis');
    await s.quest(a, 40);
    let got = 0;
    for (let i = 1; i <= 3; i++) {
      await s.kill(a);
      got += await take(a);
      assert.equal(got, 1, `after body ${i}`);
      await settle(4500);
      w.server.api.world.advanceTime(1.7);
      await settle(2500);
      assert.equal(s.stands(a), false, `not before the two hours, body ${i}: ${say(w, a)}`);
      w.server.api.world.advanceTime(0.5);
      await until(() => s.stands(a), `there for the talk after body ${i}: ${say(w, a)}`, 12_000);
    }
    await s.quest(a, 90); // the castle is open
    await s.kill(a);
    await settle(2500);
    w.server.api.world.advanceTime(5);
    await settle(5000);
    assert.equal(fact(w, a), 'dead', `up there: he is dead for good: ${say(w, a)}`);
    assert.equal(await take(a), 0, 'and has nothing');
  });

  for (const killer of [40, 20]) test(`a friend at ${killer} kills him beside the leader at 40, over a new page and a restart: once in two hours, his things once for each (${on})`, async (t) => {
    let s = await scene(t, classes), w = s.w, a = await w.join('Avis'), b = await w.join('Brannoc');
    w.party(a, b);
    await s.quest(a, 40); await s.quest(b, killer);
    await settle(2500);
    const got = { a: 0, b: 0 };
    for (let i = 1; i <= 3; i++) {
      await s.kill(b);
      got.a += await take(a); got.b += await take(b);
      assert.ok(got.a <= 1 && got.b === 1, `after body ${i}: ${JSON.stringify(got)}`);
      if (i === 2) { b.c.close(); await until(() => !w.server.roster.inWorld().some((p) => p.charId === b.charId), 'gone'); b = await w.join('Brannoc', true); }
      if (i === 3) { await settle(2500); await w.stop(); s = await scene(t, classes, w.dataDir); w = s.w; a = await w.join('Avis', true); b = await w.join('Brannoc', true); }
      await settle(4500);
      w.server.api.world.advanceTime(1.7);
      await settle(2500);
      assert.equal(s.stands(a), false, `not before the two hours, body ${i}: ${say(w, a, b)}`);
      w.server.api.world.advanceTime(0.5);
      await until(() => s.stands(a), `there for the leader after body ${i}: ${say(w, a, b)}`, 12_000);
      if (killer === 40) await until(() => s.stands(b), `and for the friend: ${say(w, a, b)}`, 12_000); else assert.equal(fact(w, b), 'dead', 'the friend, not sent there yet, has killed him');
    }
  });

  test(`a stranger waits for him too, and somebody without the quest looks on: whoever he stood up for again finds nothing more on him, whoever kills him (${on})`, async (t) => {
    const s = await scene(t, classes), { w } = s, a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas');
    w.party(a, b);
    for (const f of [a, b, c]) await s.quest(f, 40);
    await settle(2500);
    const got: Record<string, number[]> = { a: [], b: [], c: [], d: [] };
    const all = async () => { for (const [k, f] of [['a', a], ['b', b], ['c', c], ['d', d]] as const) got[k]!.push(await take(f)); };
    await s.kill(b); await all();
    await until(() => s.stands(c), `for the stranger: ${say(w, a, b, c)}`, 10_000);
    await s.kill(c); await all();
    for (let i = 0; i < 2; i++) {
      await settle(4500);
      w.server.api.world.advanceTime(2.3);
      await until(() => s.stands(c), `again for the stranger: ${say(w, a, b, c)}`, 12_000);
      await settle(2500);
      await s.kill(c); await all();
    }
    // And once more, but only the one without the quest looks before he has stood up: what is kept for the others is no fresh body.
    await settle(4500);
    w.server.api.world.advanceTime(2.3);
    await until(() => s.stands(c), `a last time: ${say(w, a, b, c)}`, 12_000);
    await settle(2500);
    await s.kill(b); await take(d);
    await until(() => s.stands(c), `for the stranger at once: ${say(w, a, b, c)}`, 12_000);
    await settle(500);
    assert.deepEqual([await take(a), await take(b)], [0, 0], 'kept for whoever killed him and their friend');
    assert.deepEqual(Object.values(got).map((g) => g.slice(2)), [[0, 0], [0, 0], [0, 0], [0, 0]], JSON.stringify(got));
  });
}
