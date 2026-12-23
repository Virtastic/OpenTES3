// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1720: THE BODY OF A QUEST'S ENEMY IS ITS KILLERS', ALSO WHEN HE STANDS AGAIN FOR THE NEXT. Somebody a quest
// needs, who attacks on sight (Dregas Volar with the Daedric Crescent, the ash vampires, Sorkvild), is fought in the shared world
// and stands again two game hours later: four minutes. The body's things went with the shared death, and whoever killed him keeps
// him dead for good: what they had not picked up by then was lost to them for ever.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1', CELL = 'magas volar', BOSS = 'lord_of_the_hall', CRESCENT = 'daedric_crescent_unique', NOTE = 'quest_note';
const REF = { __refnum: { index: 61, contentFile: 1 } };
type Body = Record<string, unknown>;
type Item = { id: string; n: number };
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const LOOT: Item[] = [{ id: CRESCENT, n: 1 }, { id: 'gold_001', n: 30 }];

async function hall(t: test.TestContext, dir = tmpDataDir(), peerName = 'simpeer-one', refs: Body = {}) {
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify({ questItems: [NOTE], questCarriers: { [BOSS]: [NOTE] } }));
  writeFileSync(pathJoin(dir, 'phase-refs.json'), JSON.stringify(refs));
  writeFileSync(pathJoin(dir, 'story-kills.json'), JSON.stringify({ [BOSS]: [{ quest: 'hall_quest', index: 100 }] }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 128, loginPerMinPerIp: 600 }, time: { scale: 0 }, sharing: { questCorpseLootSeconds: 1 } } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  let closed = false;
  const close = async () => { if (!closed) { closed = true; await server.flush(); await server.close(); } };
  t.after(close);
  const peer = await TestClient.simPeer(server.port, PASS, peerName);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
  const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
  const enter = async (c: TestClient) => {
    c.sendCellChange(CELL, 100, 0, 0);
    return (await c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL)).value as { deaths: string[]; disabled: string[]; moved: Record<string, Body> };
  };
  const join = async (name: string, existing = false) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
    const state = await enter(c);
    return { c, name, state, id: server.roster.inWorld().find((p) => p.name === name)!.id };
  };
  type Who = Awaited<ReturnType<typeof join>>;
  const kill = async (deathNo: number, by: Who[], contents: Item[] | null = LOOT) => {
    peer.sendEvent('ActorDeath', { ref: REF, cellKey: CELL, epoch, deathNo, killedRecordId: BOSS, hitters: by.map((w) => w.id), x: 500, y: 60, z: 7, rotZ: 1 });
    if (contents) peer.sendEvent('ContainerOpen', { ref: REF, cellKey: CELL, contents }); // null: nobody has looked at him
    await settle(300);
  };
  /** Two game hours and more: he stands again for everybody else. */
  const standsAgain = async () => {
    const n = evs(peer, 'ActorRevive').length;
    server.api.world.advanceTime(2.5);
    await peer.waitUntil(() => evs(peer, 'ActorRevive').length > n, 'the simulator is told to stand him up', 12_000);
    peer.sendEvent('ActorRevive', { ref: REF, cellKey: CELL, epoch });
    await settle(300);
  };
  const open = async (who: Who): Promise<string[] | undefined> => {
    const n = evs(who.c, 'ContainerState').length;
    who.c.sendEvent('ContainerOpen', { ref: REF, cellKey: CELL, contents: [] });
    await settle(300);
    return (evs(who.c, 'ContainerState').slice(n).pop()?.['items'] as Item[] | undefined)?.map((i) => i.id).sort();
  };
  let op = 0;
  const take = async (who: Who, itemId: string, n = 1, what = 'take'): Promise<unknown> => {
    const opId = ++op;
    who.c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: CELL, opId, op: what, itemId, n });
    const r = (await who.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
    return r.ok ? true : r.reason;
  };
  const again = async (who: Who) => { who.c.sendCellChange('elsewhere', 0, 0, 0); await settle(); who.c.inbox.events.length = 0; return enter(who.c); };
  return { server, peer, epoch, dir, close, join, kill, standsAgain, open, take, again, evs };
}

test('finding 1720: his killer finds what is left on the body after he stands again for others, once', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis');
  await w.kill(1, [a]);
  assert.equal(await w.take(a, 'gold_001', 30), true); // a hand on the purse, and then the next enemy
  await w.standsAgain();
  assert.deepEqual(await w.open(a), [CRESCENT]);
  assert.equal(await w.take(a, CRESCENT), true);
  assert.equal(await w.take(a, CRESCENT), 'gone');
});

test('finding 1720: the body lies there when the killer comes back, where he fell, and a stranger finds him alive', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(1, [a, b]);
  await w.standsAgain();
  const state = await w.again(a);
  assert.deepEqual(state.deaths, ['c:61:1']);
  assert.deepEqual([state.moved['c:61:1']?.['x'], state.moved['c:61:1']?.['y'], state.moved['c:61:1']?.['z']], [500, 60, 7]);
  assert.equal(await w.take(a, CRESCENT), true);
  assert.equal(await w.take(b, CRESCENT), true, 'each their own');
  const c = await w.join('Cyra');
  assert.deepEqual([c.state.deaths, c.state.disabled], [[], []], 'alive for whoever has not killed him');
  assert.notEqual(await w.take(c, CRESCENT), true);
});

test('finding 1720: the next one\'s kill leaves the first killer\'s body alone, and each has their own', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(1, [a]);
  await w.standsAgain();
  await w.kill(2, [b]);
  assert.equal(await w.take(a, 'gold_001', 30), true);
  assert.equal(await w.take(b, CRESCENT), true);
  await w.standsAgain();
  assert.deepEqual([await w.open(a), await w.open(b)], [[CRESCENT], ['gold_001']]);
});

test('finding 1720: a quest item is paid as before and does not lie there a second time', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis');
  await w.kill(1, [a], [...LOOT, { id: NOTE, n: 1 }]);
  const paid = () => w.evs(a.c, 'AdminGive').filter((e) => e['recordId'] === NOTE).length;
  await settle(1200); // the grace: it is handed over
  for (let i = 0; i < 100 && paid() === 0; i++) await settle(200); // a busy machine is late with it
  assert.equal(paid(), 1);
  await w.standsAgain();
  assert.deepEqual(await w.open(a), [CRESCENT, 'gold_001']);
});

test('finding 1720: a restart between the kill and his return loses nothing', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis');
  await w.kill(1, [a]);
  a.c.close();
  await settle();
  await w.close();
  const w2 = await hall(t, w.dir, 'simpeer-two');
  const a2 = await w2.join('Avis', true);
  await w2.standsAgain();
  assert.deepEqual(await w2.open(a2), [CRESCENT, 'gold_001']);
});

test('finding 1720: a body nobody had looked at yet is read before he stands, and is his killer\'s', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis');
  await w.kill(1, [a], null);
  const reads = setInterval(() => { // the simulator says what is on him, when it is asked
    for (const e of w.peer.inbox.events.splice(0)) {
      if (e.name === 'ContainerSeedAsk' && (e.value as Body)['corpse'] !== undefined) w.peer.sendEvent('ContainerOpen', { ref: REF, cellKey: CELL, corpse: (e.value as Body)['corpse'] as number, contents: LOOT });
      else if (e.name === 'ActorRevive') w.peer.sendEvent('ActorRevive', { ref: REF, cellKey: CELL, epoch: w.epoch });
    }
  }, 50);
  t.after(() => clearInterval(reads));
  w.server.api.world.advanceTime(2.5);
  await settle(4000);
  assert.deepEqual(await w.open(a), [CRESCENT, 'gold_001']);
  assert.equal(await w.take(a, CRESCENT), true);
});

test('finding 1720: a death from before this version (nobody named on it): he stands up as ever, stays dead for his killer, and what they put on him is kept', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis');
  await w.kill(1, [a]);
  assert.equal(await w.take(a, 'gold_001', 30), true);
  const opId = 900;
  a.c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: CELL, opId, op: 'put', itemId: 'silver spear', n: 1 });
  await a.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId);
  const doc = await w.server.world['cells'].get(CELL), d = doc.actorDeaths!['c:61:1']!;
  delete d.by; delete d.fell; delete d.rec; // as the version before has it
  await w.standsAgain();
  assert.equal(await w.open(a), undefined, 'the body is gone, as it was with that version');
  assert.deepEqual((await w.again(a)).disabled, ['c:61:1'], 'dead for its killer');
  assert.deepEqual(doc.leftOn, { 'c:61:1': { [w.server.roster.inWorld().find((p) => p.name === 'Avis')!.charId]: [{ id: 'silver spear', n: 1 }] } });
  const b = await w.join('Brannoc');
  assert.deepEqual([b.state.deaths, b.state.disabled], [[], []], 'alive for the next one');
});

type Rows = { forkCorpses?: Record<string, { at: number; chars: string[]; since?: Record<string, number>; laid?: Record<string, string[]> }> };
const aged = async (w: Awaited<ReturnType<typeof hall>>, hours: number): Promise<Rows> => {
  const doc = await (w.server.world as unknown as { cells: { get(c: string): Promise<Rows> } }).cells.get(CELL);
  for (const b of Object.values(doc.forkCorpses ?? {})) {
    b.at -= hours * 3600_000;
    for (const c of Object.keys(b.since ?? {})) b.since![c]! -= hours * 3600_000;
  }
  return doc;
};

test('finding 1840: the killer who comes back the next evening finds what there is one of, and an ordinary body has gone', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(1, [a, b]);
  assert.equal(await w.take(b, CRESCENT), true);
  await w.standsAgain();
  const doc = await aged(w, 20);
  assert.deepEqual((await w.again(b)).deaths, [], 'B has the Crescent: 30 coins wait for nobody');
  assert.deepEqual((await w.again(a)).deaths, ['c:61:1'], 'B\'s time is not A\'s');
  assert.deepEqual(await w.open(a), [CRESCENT, 'gold_001']);
  assert.equal(await w.take(a, CRESCENT), true);
  assert.equal(await w.take(a, CRESCENT), 'gone');
  assert.equal(await w.take(a, 'gold_001', 10), true, 'the window is still open');
  assert.deepEqual((await w.again(a)).deaths, [], 'and then it goes');
  assert.equal(doc.forkCorpses, undefined);
});

test('finding 1845: ... and also the one who comes back after fifteen days: only what there is one of is left by then', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis');
  await w.kill(1, [a]);
  await w.standsAgain();
  const doc = await aged(w, 15 * 24);
  assert.deepEqual((await w.again(a)).deaths, ['c:61:1']);
  assert.deepEqual(await w.open(a), [CRESCENT]);
  assert.equal(await w.take(a, CRESCENT), true);
  assert.deepEqual((await w.again(a)).deaths, []);
  assert.equal(doc.forkCorpses, undefined);
});

// Finding 2362: 1721 keeps what somebody put on a body for his NEXT body. Whoever is dead for his killer for good has none.
test('finding 2362: what a killer put on the body themselves is still there the next evening, and after fifteen days', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(1, [a, b]);
  for (const who of [a, b]) assert.equal(await w.take(who, CRESCENT), true);
  assert.equal(await w.take(a, 'steel_cuirass', 1, 'put'), true); // while the death is still everybody's
  await w.standsAgain();
  assert.equal(await w.take(a, 'bitter_cup_of_tea', 4, 'put'), true); // and when the body is his killers' own
  await aged(w, 20);
  assert.deepEqual((await w.again(b)).deaths, [], 'B put nothing there');
  assert.deepEqual((await w.again(a)).deaths, ['c:61:1']);
  assert.deepEqual(await w.open(a), ['bitter_cup_of_tea', 'gold_001', 'steel_cuirass']);
  const c = await w.join('Cyra');
  await w.kill(2, [c]); // the next one's kill leaves it alone
  await w.standsAgain();
  const doc = await aged(w, 15 * 24);
  assert.deepEqual((await w.again(a)).deaths, ['c:61:1']);
  assert.deepEqual(await w.open(a), ['bitter_cup_of_tea', 'steel_cuirass'], 'his gold has gone');
  assert.equal(await w.take(a, 'steel_cuirass'), true);
  assert.equal(await w.take(a, 'steel_cuirass'), 'gone');
  assert.equal(await w.take(a, 'bitter_cup_of_tea', 4), true);
  await w.again(c); // hers lies there with the Crescent
  assert.deepEqual((await w.again(a)).deaths, [], 'fetched: now it goes');
  assert.deepEqual(Object.keys(doc.forkCorpses!['c:61:1']!.laid ?? {}), [], 'and nothing of it is kept');
});

test('finding 1844: a body some script keeps lying there is not full again after fifteen days', async (t) => {
  const w = await hall(t);
  w.server.world.scriptEnableTarget = (_cell, ref) => ref === 'c:61:1';
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(1, [a, b]);
  await w.standsAgain();
  assert.equal(await w.take(a, CRESCENT), true);
  await aged(w, 15 * 24);
  assert.deepEqual((await w.again(a)).deaths, ['c:61:1'], 'it lies there, as its script has it');
  assert.deepEqual(await w.open(a), []);
  assert.equal(await w.take(a, CRESCENT), 'gone');
  await w.again(b);
  assert.deepEqual(await w.open(b), [CRESCENT], 'B had not come yet');
});

test('finding 1846: three hundred others kill him before his first killer comes back: the Crescent waits, and who has fetched theirs is forgotten', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis');
  await w.kill(1, [a]);
  await w.standsAgain();
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ forkCorpses?: Record<string, { chars: string[]; views?: Record<string, unknown> }> }> } }).cells.get(CELL);
  const fc = doc.forkCorpses!['c:61:1']!;
  for (let i = 0; i < 300; i++) { fc.chars.push(`@other${i}`); (fc.views ??= {})[`@other${i}`] = { items: [], stateSeq: 3 }; }
  const b = await w.join('Brannoc');
  await w.kill(2, [b]);
  await w.standsAgain();
  const now = doc.forkCorpses!['c:61:1']!;
  assert.equal(now.chars.length, 2 + 256);
  assert.deepEqual((await w.again(a)).deaths, ['c:61:1']);
  assert.equal(await w.take(a, CRESCENT), true);
  assert.equal(await w.take(b, CRESCENT), true);
});

test('finding 1847: seventy people bring him down together: each of them has a body to search, also when he falls again before they do', async (t) => {
  const w = await hall(t);
  const all: Awaited<ReturnType<typeof w.join>>[] = [];
  for (let i = 0; i < 70; i++) all.push(await w.join(`Fighter ${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`));
  await w.kill(1, all, [...LOOT, { id: NOTE, n: 1 }]);
  const without = () => all.filter((x) => !w.evs(x.c, 'AdminGive').some((e) => e['recordId'] === NOTE)).map((x) => x.name);
  for (let i = 0; i < 100 && without().length > 0; i++) await settle(200); // a busy machine is late with it
  await settle(300);
  assert.deepEqual(without(), [], 'the thing a quest asks for is handed to each of them');
  assert.deepEqual(all.filter((x) => w.evs(x.c, 'AdminGive').filter((e) => e['recordId'] === NOTE).length !== 1).map((x) => x.name), [], 'once');
  await w.standsAgain();
  const late = await w.join('Brannoc');
  await w.kill(2, [late]);
  await w.standsAgain();
  for (const who of [all[0]!, all[5]!, all[63]!, all[64]!, all[69]!]) {
    assert.deepEqual(await w.open(who), [CRESCENT, 'gold_001'], who.name);
    assert.equal(await w.take(who, CRESCENT), true, who.name);
    assert.equal(await w.take(who, CRESCENT), 'gone', who.name);
  }
});

// The timer and the clock are two clocks. Read a millisecond apart, whoever came first was "not due yet" and was never asked again.
test('finding 2005: the clock is a little behind the timer: his killers are handed the quest thing all the same, once', async (t) => {
  const w = await hall(t);
  const all = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Cyra')];
  await w.kill(1, all, [...LOOT, { id: NOTE, n: 1 }]);
  const real = Date.now;
  t.after(() => { Date.now = real; });
  Date.now = () => real() - 100;
  const paid = () => all.map((x) => w.evs(x.c, 'AdminGive').filter((e) => e['recordId'] === NOTE).length);
  for (let i = 0; i < 40 && paid().includes(0); i++) await settle(200);
  await settle(500);
  assert.deepEqual(paid(), [1, 1, 1]);
});

test('finding 1841: what a killer was handed is not on their copy of the body any more, and is on a quicker friend\'s only until they take it', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(1, [a, b], [...LOOT, { id: NOTE, n: 1 }]);
  assert.equal(await w.take(b, NOTE), true);
  assert.deepEqual(await w.open(a), [CRESCENT, 'gold_001', NOTE]);
  await a.c.waitUntil(() => w.evs(a.c, 'AdminGive').some((e) => e['recordId'] === NOTE), 'A is handed it'); // not 1.2 s: a loaded machine takes longer
  await settle(300);
  assert.deepEqual([a, b].map((x) => w.evs(x.c, 'AdminGive').filter((e) => e['recordId'] === NOTE).length), [1, 0]);
  assert.ok(w.evs(a.c, 'ContainerUpdate').some((e) => (e['delta'] as Body)['itemId'] === NOTE && (e['delta'] as Body)['dn'] === -1), 'A\'s open window is told');
  assert.equal(await w.take(a, NOTE), 'gone');
  assert.deepEqual([await w.open(a), await w.open(b)], [[CRESCENT, 'gold_001'], [CRESCENT, 'gold_001']]);
});

test('finding 1841: ... also when nobody had looked at the body before', async (t) => {
  const w = await hall(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(1, [a], null);
  await a.c.waitEvent('AdminGive', (v) => (v as Body)['recordId'] === NOTE);
  w.peer.sendEvent('ContainerOpen', { ref: REF, cellKey: CELL, contents: [...LOOT, { id: NOTE, n: 1 }] });
  await settle(300);
  assert.deepEqual(await w.open(a), [CRESCENT, 'gold_001']);
  assert.deepEqual(await w.open(b), [CRESCENT, 'gold_001', NOTE], 'nobody has handed it to B');
});

for (const looked of [true, false]) test(`finding 1621: what his own death script put on him is on his killer's body after he stands again (${looked ? 'somebody had' : 'nobody had'} looked at him)`, async (t) => {
  const w = await hall(t, tmpDataDir(), 'simpeer-one', { [CELL]: { 'c:61:0': { id: BOSS, ops: ['additem'], stages: [] } } });
  const a = await w.join('Avis');
  await w.kill(1, [a], looked ? LOOT : null);
  a.c.sendEvent('ScriptEffect', { kind: 'additem', ref: REF, cellKey: CELL, script: 'bossscript', args: { item: 'ingred_vampire_dust_01', count: 1 } });
  await settle(300);
  w.peer.inbox.events.length = 0;
  const up = w.standsAgain();
  if (!looked) {
    const ask = (await w.peer.waitEvent('ContainerSeedAsk', () => true, 12_000)).value as Body;
    w.peer.sendEvent('ContainerOpen', { ref: REF, cellKey: CELL, contents: LOOT, corpse: ask['corpse'] as number });
  }
  await up;
  assert.deepEqual(await w.open(a), [CRESCENT, 'gold_001', 'ingred_vampire_dust_01']);
});
