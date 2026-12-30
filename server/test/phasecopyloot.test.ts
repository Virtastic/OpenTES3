// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 780: THE BODY OF AN ACTOR A QUEST BROUGHT IN IS ITS KILLERS' TO LOOT. An actor only some
// characters' worlds hold (an `enabled` fact, or a ref a script Enables) dies as the `dead` fact of
// whoever killed it, and that fact put the body out of their phase: it lay on their screens and
// every open of it was dropped in silence. Almalexia in the Clockwork City carries Barilzar's
// Mazed Band, the only way out of Sotha Sil. The holder is now asked for the body at the death,
// before it stands its copy up again, and each killer loots their own copy of it (as finding 069).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { WorldState } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0', PEER_PASS = 'peer-pass', X = 'c:63:1', BAND = 'mazed_band_end', SWORD = 'sword of almalexia';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
type Body = Record<string, unknown>;
type Item = { id: string; n: number };
const BODY: Item[] = [{ id: BAND, n: 1 }, { id: SWORD, n: 1 }];

async function world(t: test.TestContext, over: { shown?: 'fact' | 'script'; table?: Body; economy?: Body } = {}) {
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify(over.table ?? {}));
  // 'script': the retail case, a ref some script Enables (enableTargets); 'fact': only a character's fact shows it
  writeFileSync(pathJoin(dir, 'phase-refs.json'), JSON.stringify({ [CELL]: { 'c:63:0': { id: 'almalexia_warrior',
    ops: over.shown === 'fact' ? ['disable'] : ['disable', 'enable'] } } }));
  writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({ almalexiascript: { run: 'client' } }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true }, economy: over.economy ?? {} } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    return { c, me: server.roster.inWorld().find((p) => p.name === name)! };
  };
  type Who = Awaited<ReturnType<typeof join>>;
  const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
  const enable = (...who: Who[]) => { for (const w of who) assert.equal(server.phaseFacts.set(w.me.charId, CELL, X, { t: 'enabled' }), true); };
  /** The peer reports the kill; what it was asked, in order. */
  const kill = async (killer: Who, deathNo: number, hitters: Who[] = [killer]) => {
    peer.inbox.events.length = 0;
    peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo, killedRecordId: 'almalexia_warrior',
      killerPlayerId: killer.me.id, hitters: hitters.map((h) => h.me.id) });
    await settle(400);
    return peer.inbox.events.map((e) => e.name).filter((n) => n === 'ContainerSeedAsk' || n === 'ActorRevive');
  };
  /** The peer's answer to the ask it was sent (nothing when it was never asked). */
  const answer = async (contents: Item[]) => {
    const ask = evs(peer, 'ContainerSeedAsk').pop();
    if (ask) peer.sendEvent('ContainerOpen', { ref: R(63), cellKey: CELL, corpse: ask['corpse'] as number, contents });
    await settle(200);
  };
  /** The peer says the copy it was told to stand up stands. */
  const revived = () => peer.sendEvent('ActorRevive', { ref: R(63), cellKey: CELL, epoch });
  const open = async (who: Who): Promise<Item[] | undefined> => {
    who.c.inbox.events.length = 0;
    who.c.sendEvent('ContainerOpen', { ref: R(63), cellKey: CELL, contents: [] });
    await settle(400);
    return evs(who.c, 'ContainerState').pop()?.['items'] as Item[] | undefined;
  };
  let opId = 100;
  const take = async (who: Who, itemId: string, n = 1): Promise<Body> => {
    const id = ++opId;
    who.c.sendEvent('ContainerOpRequest', { ref: R(63), cellKey: CELL, opId: id, op: 'take', itemId, n });
    await who.c.waitUntil(() => evs(who.c, 'ContainerOpResult').some((v) => v['opId'] === id), 'answered');
    return evs(who.c, 'ContainerOpResult').find((v) => v['opId'] === id)!;
  };
  return { server, peer, join, evs, enable, kill, answer, revived, open, take };
}

for (const shown of ['fact', 'script'] as const) {
  test(`finding 780 wired: the killer of a quest-enabled actor loots its body (shown by ${shown})`, async (t) => {
    const w = await world(t, { shown });
    const a = await w.join('Avis');
    if (shown === 'fact') w.enable(a);
    const order = await w.kill(a, 1);
    assert.equal(order[0], 'ContainerSeedAsk', `the holder is asked for the body before it stands its copy up (${order.join(',')})`);
    await w.answer(BODY);
    const items = await w.open(a);
    assert.deepEqual(items?.map((i) => i.id).sort(), [BAND, SWORD], 'the killer is sent what is on the body');
    assert.equal((await w.take(a, BAND))['ok'], true, 'and takes the band');
    assert.equal((await w.take(a, BAND))['reason'], 'gone', 'once');
  });
}

test('finding 780 wired: two friends who killed her together each loot a body of their own', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(a, 1, [a, b]);
  await w.answer(BODY);
  for (const who of [a, b]) {
    assert.deepEqual((await w.open(who))?.map((i) => i.id).sort(), [BAND, SWORD], `${who.me.name}'s own copy of the body`);
    assert.equal((await w.take(who, BAND))['ok'], true, `${who.me.name} has a band`);
  }
});

for (const late of [false, true]) test(`findings 780, 2364 wired: a holder that ${late ? 'answers late: the body is its killer\'s all the same, once' : 'never answers opens nothing of the next character\'s'}`, async (t) => {
  const was = WorldState.FORK_CORPSE_WAIT_MS;
  WorldState.FORK_CORPSE_WAIT_MS = 300;
  t.after(() => { WorldState.FORK_CORPSE_WAIT_MS = was; });
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(a, 1);
  await w.server.world['cells'].get(CELL);
  await a.c.waitUntil(() => !w.server.world.forkCorpseAsked(CELL, X), 'the ask ran out');
  if (late) await w.answer(BODY);
  const doc = await w.server.world['cells'].get(CELL);
  assert.equal(doc.containers[X], undefined, 'a late answer never becomes the shared row');
  assert.deepEqual((await w.open(a))?.map((i) => i.id).sort(), late ? [BAND, SWORD] : undefined);
  assert.equal((await w.take(b, BAND))['ok'], false, 'nobody else\'s');
  if (!late) return;
  assert.equal((await w.take(a, BAND))['ok'], true);
  await w.answer(BODY); // said twice
  assert.deepEqual((await w.open(a))?.map((i) => i.id), [SWORD]);
});

test('finding 780 wired: a body a script enables lies there at every return, and still holds its loot the next day', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await w.kill(a, 1);
  await w.answer(BODY);
  const doc = await w.server.world['cells'].get(CELL);
  doc.forkCorpses![X]!.at -= 86_400_000;
  assert.deepEqual((await w.open(a))?.map((i) => i.id).sort(), [BAND, SWORD]);
});

/** A killed her, the peer stood her up again, and B's own quest brings her in a moment later. */
async function secondKill(t: test.TestContext) {
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  assert.equal(w.server.phaseFacts.set(b.me.charId, CELL, X, { t: 'disabled' }), true); // B's quest has not brought her in yet
  await w.kill(a, 1);
  await w.answer(BODY);
  assert.equal((await w.take(a, BAND))['ok'], true);
  w.revived();
  w.enable(b);
  await settle();
  await w.kill(b, 2);
  await w.answer(BODY);
  return { ...w, a, b };
}

test('finding 781 wired: the next character\'s kill of an actor that has just stood up again is a new death, not the echo of the first', async (t) => {
  const w = await secondKill(t);
  assert.equal(w.server.world.viewerFacts?.(w.b.me.charId, CELL)?.[X]?.t, 'dead', 'B holds the death');
  assert.equal(w.evs(w.b.c, 'ActorDeath').length, 1, 'and saw her die');
  assert.deepEqual((await w.open(w.b))?.map((i) => i.id).sort(), [BAND, SWORD], 'B\'s own fight, B\'s own body');
});

test('finding 782 wired: another character\'s kill of the same actor leaves what is on the first killer\'s body', async (t) => {
  const w = await secondKill(t);
  assert.equal((await w.take(w.b, BAND))['ok'], true);
  assert.deepEqual((await w.open(w.a))?.map((i) => i.id), [SWORD], 'A\'s body still holds what A left on it, and no second band');
  assert.equal((await w.take(w.a, SWORD))['ok'], true);
  assert.deepEqual((await w.open(w.b))?.map((i) => i.id), [SWORD], 'and A takes nothing of B\'s');
});

test('finding 1842: a quest-enabled body with nothing on it but what its killers were handed is empty for them, not the pack of whoever stands there next', async (t) => {
  const w = await world(t, { table: { questItems: [BAND], questCarriers: { almalexia_warrior: [BAND] } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.kill(a, 1, [a, b]);
  await w.answer([{ id: BAND, n: 1 }]);
  w.revived();
  await settle();
  assert.equal(w.evs(a.c, 'AdminGive').filter((e) => e['recordId'] === BAND).length, 1);
  w.peer.sendEvent('ContainerOpen', { ref: R(63), cellKey: CELL, contents: [{ id: BAND, n: 1 }] }); // the one who stands there again
  await settle();
  for (const who of [a, b]) {
    assert.deepEqual(await w.open(who), []);
    assert.equal((await w.take(who, BAND))['ok'], false);
  }
});

test('finding 1844: fifteen days later the body of somebody a quest brought in lies there as they left it: not full again, and not without what they had no time to fetch', async (t) => {
  const w = await world(t, { table: { loneItems: [SWORD] } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.enable(a, b);
  await w.kill(a, 1, [a, b]);
  await w.answer([{ id: SWORD, n: 1 }]);
  w.revived();
  await settle();
  assert.equal((await w.take(a, SWORD))['ok'], true);
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ forkCorpses?: Record<string, { at: number }> }> } }).cells.get(CELL);
  for (const f of Object.values(doc.forkCorpses ?? {})) f.at -= 15 * 24 * 3600_000;
  w.peer.sendEvent('ContainerOpen', { ref: R(63), cellKey: CELL, contents: [{ id: SWORD, n: 1 }] }); // the one who stands there for the next
  await settle();
  for (const who of [a, b]) { // both come back
    who.c.sendCellChange('elsewhere', 0, 0, 0);
    await settle();
    who.c.sendCellChange(CELL, 4096, 4096, 0);
    await settle(400);
  }
  assert.deepEqual(await w.open(a), []);
  assert.equal((await w.take(a, SWORD))['ok'], false, 'a second sword');
  assert.deepEqual((await w.open(b))?.map((i) => i.id), [SWORD]);
  assert.equal((await w.take(b, SWORD))['ok'], true);
});

// Finding 791: the Rite of the Wolf Giver: the innocent a script enables is killed, and her heart, which the witch has turned
// into the Heart of the Wolf, goes back into the body: her script waits for it there (BM_WolfGiver 105). With [economy]
// bindHandedOut it is bound, and the body is each killer's own.
test('a bound quest item can be laid into the body its story asks it for', async (t) => {
  const HEART = 'ingred_wolf_heart';
  const w = await world(t, { table: { handedOut: { [HEART]: ['bm_wolfgiver'] } }, economy: { bindHandedOut: true } });
  const a = await w.join('Avis');
  await w.kill(a, 1);
  await w.answer(BODY);
  await w.open(a);
  a.c.sendEvent('PlayerInventory', { items: [{ id: HEART, n: 1 }] });
  a.c.sendEvent('ContainerOpRequest', { ref: R(63), cellKey: CELL, opId: 7, op: 'put', itemId: HEART, n: 1 });
  await a.c.waitUntil(() => w.evs(a.c, 'ContainerOpResult').some((v) => v['opId'] === 7), 'answered');
  assert.equal(w.evs(a.c, 'ContainerOpResult').find((v) => v['opId'] === 7)!['ok'], true);
  assert.ok((await w.open(a))?.some((i) => i.id === HEART), 'it lies there');
});
