// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-678 (s460, bake-9 sweep on cbaf0687): "the looted ring was taken back (0 !== 1)", with
// "[mp] container op rejected: nostate" and world.container_seed_timeout fallback false. The
// server half of s460, replayed message by message on a real server with the retail rows for
// Brallion: his own script moves him from the Great Market (17,4) to Fara's Hole in the Wall at
// TG_SS_GreedySlaver 10 (a `moved` fact, OT3-271), the holder stands a copy of him in Fara's for
// A's phase, A kills the copy and opens the body.
//   - The holder is asked about THE COPY (vphase), and its read seeds the row A loots: the take
//     of the ring lands and stays. Before, the ask named the original (alive, at home), the
//     holder answered for 17,4, and the take was refused `nostate`.
//   - The death is A's fact (`dead`, under the home cell): Brallion does not stand in Fara's
//     again for A, and still stands at home for B, who never took the errand.
//   - The same route serves a live relocated copy (its barter stock), a read for a copy in its
//     home cell or one nobody asked about is dropped, and a unique's corpse keeps only its quest
//     items where the no-drop rule is on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1';
const HOME = '17,4';
const DEST = "sadrith mora, fara's hole in the wall";
// Wire refs: Morrowind.esm is content file 1 (helpers.ts MANIFEST); phase-refs.json keys it as
// the scanner does (file 0).
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const INDEX = 359946;
const BRALLION = `c:${INDEX}:1`;
const RING = 'exquisite_ring_brallion';
const SHIRT = 'expensive_shirt_02';
type Body = Record<string, unknown>;
type Items = { id: string; n: number }[];
type Result = { opId: number; ok: boolean; reason?: string };
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const countIn = (items: Items, id: string): number => items.filter((i) => i.id === id).reduce((n, i) => n + i.n, 0);
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);

async function world(t: test.TestContext, opts: { contentTable?: Record<string, unknown>; economy?: Record<string, unknown> } = {}) {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'phase-refs.json'), JSON.stringify({
    [HOME]: { [`c:${INDEX}:0`]: { id: 'brallion', ops: ['additem', 'move', 'removeitem'], stages: ['tg_ss_greedyslaver:10', 'tg_ss_greedyslaver:30', 'tg_ss_greedyslaver:50'] } },
    [DEST]: { [`c:${INDEX}:0`]: { id: 'brallion', ops: ['move'], stages: ['tg_ss_greedyslaver:10'], home: HOME } },
  }));
  if (opts.contentTable) writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify(opts.contentTable));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true }, time: { scale: 0 },
      // The peer here is this process too: a machine that stands still for 2.5 s (the default) let the server give up on an answer that was there.
      economy: { containerSeedWaitMs: 60_000, ...opts.economy } } as never,
  });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const epochs = new Map<string, number>();
  let peerCell = '';
  const hold = async (cellKey: string): Promise<number> => {
    peer.sendCellChange(cellKey, 100, 100, 0);
    peerCell = cellKey;
    const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === cellKey)).value as { epoch: number }).epoch;
    epochs.set(cellKey, epoch);
    return epoch;
  };
  await hold(HOME);
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(HOME, 100, 100, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === HOME), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id, name };
  };
  type Who = Awaited<ReturnType<typeof join>>;
  /** brallionScript on the player's client at journal 10: PositionCell into Fara's. */
  const relocate = async (who: Who) => {
    who.c.sendEvent('ScriptEffect', { ref: R(INDEX), cellKey: HOME, kind: 'move', args: { x: 80, y: 100, z: 140, rotZ: 0, destCellKey: DEST }, script: 'brallionscript' });
    await who.c.waitUntil(() => server.world.viewerFacts?.(who.charId, HOME)?.[BRALLION]?.t === 'moved', 'the moved fact');
  };
  /** The player walks into `cellKey`; the peer holds it; the row of the copy there, if any. */
  const enter = async (who: Who, cellKey: string) => {
    peer.inbox.events.length = 0;
    who.c.inbox.events.length = 0;
    who.c.sendCellChange(cellKey, 267, 138, 495);
    await who.c.waitUntil(() => server.roster.inWorld().some((p) => p.name === who.name && p.cellKey === cellKey), `in ${cellKey}`);
    // The peer stands where it last went: a cell it already holds is read again (ResyncRequest).
    let epoch = epochs.get(cellKey);
    if (peerCell === cellKey && epoch !== undefined) peer.sendEvent('ResyncRequest', { cellKey });
    else epoch = await hold(cellKey);
    await settle(300);
    const states = evs(peer, 'WorldCellState').filter((s) => s['cellKey'] === cellKey);
    const rows = (states[states.length - 1]?.['variants'] ?? []) as { ref: string; phase: string; from?: string }[];
    return { epoch, row: rows.find((r) => r.ref === BRALLION) };
  };
  const take = async (who: Who, opId: number, itemId: string): Promise<Result> => {
    who.c.sendEvent('ContainerOpRequest', { ref: R(INDEX), cellKey: DEST, opId, op: 'take', itemId, n: 1 });
    return (await who.c.waitEvent('ContainerOpResult', (v) => (v as Result).opId === opId, 8000)).value as Result;
  };
  return { server, peer, join, relocate, enter, take };
}

test('a relocated quest NPC killed where the quest put him: the body is seeded from the holder\'s copy and the ring stays taken (s460)', async (t) => {
  const { server, peer, join, relocate, enter, take } = await world(t);
  const a = await join('gs-a');
  const b = await join('gs-b');
  await relocate(a);
  const { epoch, row } = await enter(a, DEST);
  assert.ok(row, 'the holder was given no copy of Brallion in Fara\'s for A\'s phase');
  assert.equal(row.from, HOME);
  const K = row.phase;

  // A kills the copy (the holder's report names the original + A's phase).
  peer.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(INDEX), cellKey: DEST, epoch, vphase: K, deathNo: 1, killedRecordId: 'brallion', killerPlayerId: a.id });
  await a.c.waitEvent('ActorDeath');
  // The death is A's fact, under the home cell; the holder is asked for the corpse of THE COPY
  // before the cell state that drops it.
  await a.c.waitUntil(() => server.world.viewerFacts?.(a.charId, HOME)?.[BRALLION]?.t === 'dead', 'A\'s dead fact');
  await peer.waitUntil(() => evs(peer, 'ContainerSeedAsk').length > 0, 'the ask for the corpse');
  const order = peer.inbox.events.filter((e) => e.name === 'ContainerSeedAsk' || e.name === 'AvatarPhase' || (e.name === 'WorldCellState' && (e.value as Body)['cellKey'] === DEST)).map((e) => e.name);
  assert.equal(order[0], 'ContainerSeedAsk', `the phase lost the copy before its corpse was asked for: ${order.join(',')}`);
  const ask = evs(peer, 'ContainerSeedAsk')[0]!;
  assert.equal(ask['vphase'], K, 'the ask does not name the copy');
  assert.equal(ask['cellKey'], DEST);
  assert.deepEqual(ask['ref'], R(INDEX));
  assert.equal(server.world.viewerFacts?.(b.charId, HOME), undefined, 'B, who never took the errand, got a fact');
  // The holder's next cell state has no copy for a phase that holds him dead (in production the
  // fact write sends it at once: the body is gone from the peer when its read arrives here).
  peer.inbox.events.length = 0;
  peer.sendEvent('ResyncRequest', { cellKey: DEST });
  const after = (await peer.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === DEST)).value as Body;
  assert.ok(!((after['variants'] ?? []) as { ref: string }[]).some((r) => r.ref === BRALLION), 'the copy still stands for a phase that holds him dead');
  assert.equal(server.world.variants.get(DEST, BRALLION, K), undefined);

  // The holder's read of the copy (objects.lua answers at once, naming the copy).
  peer.inbox.events.length = 0;
  peer.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, vphase: K, contents: [{ id: RING, n: 1 }, { id: SHIRT, n: 1 }] });
  await settle(300);
  assert.equal(evs(peer, 'ContainerState').length, 0, 'the copy\'s contents were sent back to the holder as the original\'s state');

  // A opens the body lying on their screen: served from that row, nobody is asked again.
  a.c.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, contents: [{ id: RING, n: 1 }, { id: SHIRT, n: 1 }] });
  const st = (await a.c.waitEvent('ContainerState')).value as { items: Items };
  assert.equal(countIn(st.items, RING), 1, `the body holds no ring: ${JSON.stringify(st.items)}`);
  assert.equal(evs(peer, 'ContainerSeedAsk').length, 0, 'the holder was asked again');
  const res = await take(a, 1, RING);
  assert.equal(res.ok, true, `the take of the ring was refused: ${res.reason}`);
  // ...and stays: a re-open shows A's copy without it, a second take finds it gone.
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST });
  const re = (await a.c.waitEvent('ContainerState')).value as { items: Items };
  assert.equal(countIn(re.items, RING), 0, 'the ring is back on the body');
  assert.equal(countIn(re.items, SHIRT), 1);
  assert.equal((await take(a, 2, RING)).reason, 'gone');

  // The shared world took nothing: Brallion's row at home was never written, and no death either.
  const home = await (server.world as unknown as { cells: { get(k: string): Promise<{ containers: Record<string, unknown>; actorDeaths?: Record<string, unknown> }> } }).cells.get(HOME);
  assert.equal(home.containers[BRALLION], undefined, 'the home row was seeded from the copy');
  assert.equal(home.actorDeaths?.[BRALLION], undefined, 'the shared Brallion died');

  // A leaves and comes back: no copy is stood up again (he is dead for A).
  a.c.sendCellChange(HOME, 100, 100, 0);
  await a.c.waitUntil(() => server.roster.inWorld().some((p) => p.name === a.name && p.cellKey === HOME), 'A back in the market');
  const back = await enter(a, DEST);
  assert.equal(back.row, undefined, 'Brallion stands in Fara\'s again for the character who killed him');
});

test('a live relocated copy: the first open asks the holder about the copy and is served from its read', async (t) => {
  const { peer, join, relocate, enter, take } = await world(t);
  const a = await join('gs-a');
  await relocate(a);
  const { row } = await enter(a, DEST);
  assert.ok(row);
  peer.inbox.events.length = 0;
  a.c.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, contents: [{ id: RING, n: 1 }] });
  const ask = (await peer.waitEvent('ContainerSeedAsk')).value as Body;
  assert.equal(ask['vphase'], row.phase, 'the ask names the original, which stands in another cell');
  // An answer for the original (what the holder used to send) seeds nothing here.
  peer.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, vphase: 'fnot-a-phase', contents: [{ id: 'gold_001', n: 50000 }] });
  await settle(200);
  assert.equal(evs(a.c, 'ContainerState').length, 0, 'a read for a copy nobody asked about was served');
  peer.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, vphase: row.phase, contents: [{ id: RING, n: 1 }, { id: SHIRT, n: 1 }], gold: 250 });
  const st = (await a.c.waitEvent('ContainerState')).value as { items: Items; gold?: number };
  assert.equal(countIn(st.items, SHIRT), 1, 'served from the opener\'s own claim, not the holder\'s read');
  assert.equal(st.gold, 250);
  assert.equal((await take(a, 1, SHIRT)).ok, true);
});

test('a unique\'s relocated corpse keeps only its quest items where the no-drop rule is on', async (t) => {
  const { server, peer, join, relocate, enter, take } = await world(t, {
    contentTable: { uniqueActors: ['brallion'], questItems: [RING], questCarriers: { brallion: [RING] } },
    economy: { noDrop: true },
  });
  const a = await join('gs-a');
  await relocate(a);
  const { epoch, row } = await enter(a, DEST);
  assert.ok(row);
  peer.sendEvent('ActorDeath', { ref: R(INDEX), cellKey: DEST, epoch, vphase: row.phase, deathNo: 1, killedRecordId: 'brallion', killerPlayerId: a.id });
  await peer.waitEvent('ContainerSeedAsk');
  peer.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, vphase: row.phase, contents: [{ id: RING, n: 1 }, { id: SHIRT, n: 1 }] });
  await settle(300);
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, contents: [{ id: RING, n: 1 }, { id: SHIRT, n: 1 }] });
  const st = (await a.c.waitEvent('ContainerState')).value as { items: Items };
  assert.deepEqual(st.items.map((i) => i.id), [RING], 'the unique\'s gear is on the body');
  assert.equal((await take(a, 1, RING)).ok, true);
  // Taken from the body, so the grace owes nothing more (one ring, not two).
  await settle(200);
  const doc = server.playerStore.getCached(a.charId) as { questLoot?: string[]; questLootOwed?: { ref: string }[] } | undefined;
  assert.ok((doc?.questLoot ?? []).some((k) => k.endsWith(`|${BRALLION}|${RING}`)), `the take was not filed: ${JSON.stringify(doc?.questLoot)}`);
});

test('the body opened before the holder\'s read arrives: the opener waits for it, no second ask, and the parked take lands', async (t) => {
  const { peer, join, relocate, enter } = await world(t);
  const a = await join('gs-a');
  await relocate(a);
  const { epoch, row } = await enter(a, DEST);
  assert.ok(row);
  peer.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(INDEX), cellKey: DEST, epoch, vphase: row.phase, deathNo: 1, killedRecordId: 'brallion', killerPlayerId: a.id });
  await peer.waitUntil(() => evs(peer, 'ContainerSeedAsk').length === 1, 'the ask for the corpse');
  // A is quicker than the holder: the open and the take are parked.
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, contents: [{ id: RING, n: 1 }, { id: 'gold_001', n: 9000 }] });
  a.c.sendEvent('ContainerOpRequest', { ref: R(INDEX), cellKey: DEST, opId: 1, op: 'take', itemId: RING, n: 1 });
  await settle(300);
  assert.equal(evs(peer, 'ContainerSeedAsk').length, 1, 'a second ask went out (the holder answers an unnamed one from the original)');
  assert.equal(evs(a.c, 'ContainerState').length, 0, 'A was served before the holder\'s read');
  peer.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, vphase: row.phase, contents: [{ id: RING, n: 1 }, { id: SHIRT, n: 1 }] });
  const res = (await a.c.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 1)).value as Result;
  assert.equal(res.ok, true, `the parked take was refused: ${res.reason}`);
  const st = evs(a.c, 'ContainerState')[0] as { items: Items } | undefined;
  assert.ok(st, 'A got no state');
  assert.equal(countIn(st.items, 'gold_001'), 0, 'A\'s own claim became the body\'s contents');
  assert.equal(countIn(st.items, SHIRT), 1);
});

test('finding 566: what a quest handed him goes with him: his copy has it in the fight, his killer finds it on the body, nobody else does', async (t) => {
  const SWORD = 'chrysamere';
  const { server, peer, join, relocate, enter, take } = await world(t);
  const handIn = async (who: Awaited<ReturnType<typeof join>>) => {
    who.c.sendEvent('ScriptEffect', { ref: R(INDEX), cellKey: HOME, kind: 'additem', args: { item: SWORD, count: 1 }, script: '@dialogue:brallion' });
    await who.c.waitUntil(() => server.world.viewerFacts?.(who.charId, HOME)?.[BRALLION] !== undefined, 'the gift');
  };
  const kill = async (who: Awaited<ReturnType<typeof join>>, epoch: number, phase: string, deathNo: number, contents: Items) => {
    peer.inbox.events.length = 0;
    peer.sendEvent('ActorDeath', { ref: R(INDEX), cellKey: DEST, epoch, vphase: phase, deathNo, killedRecordId: 'brallion', killerPlayerId: who.id });
    await peer.waitEvent('ContainerSeedAsk');
    peer.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, vphase: phase, contents });
    await settle(300);
  };
  const open = async (who: Awaited<ReturnType<typeof join>>): Promise<Items> => {
    who.c.inbox.events.length = 0;
    who.c.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST });
    return ((await who.c.waitEvent('ContainerState')).value as { items: Items }).items;
  };
  const a = await join('gs-a');
  await handIn(a);
  await relocate(a);
  const { epoch, row } = await enter(a, DEST);
  assert.ok(row);
  assert.deepEqual((row as { inv?: unknown }).inv, { [SWORD]: 1 }, 'he stands in the arena without the sword he was handed');

  // Alive: the holder reads him with the sword; A is shown one, and the row everybody shares has none.
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST });
  await peer.waitEvent('ContainerSeedAsk');
  peer.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, vphase: row.phase, contents: [{ id: SHIRT, n: 1 }, { id: SWORD, n: 1 }] });
  assert.equal(countIn(((await a.c.waitEvent('ContainerState')).value as { items: Items }).items, SWORD), 1, 'counted twice: on the copy and as the gift');

  await kill(a, epoch, row.phase, 1, [{ id: SHIRT, n: 1 }, { id: SWORD, n: 1 }]);
  assert.equal(countIn(await open(a), SWORD), 1, 'the sword is not on the body');
  assert.equal((await take(a, 1, SWORD)).ok, true);
  assert.equal((await take(a, 2, SWORD)).ok, false, 'a second sword');
  assert.equal(countIn(await open(a), SHIRT), 1);

  // B's quest put him there too, but B handed him nothing.
  const b = await join('gs-b');
  await relocate(b);
  const his = await enter(b, DEST);
  assert.ok(his.row);
  await kill(b, his.epoch, his.row.phase, 2, [{ id: SHIRT, n: 1 }]);
  assert.deepEqual((await open(b)).map((i) => i.id), [SHIRT], 'B finds A\'s sword');
});

test('finding 567: who only saw him fall takes nothing from the body: he stands there again for them in a moment', async (t) => {
  const { server, peer, join, relocate, enter, take } = await world(t);
  const a = await join('gs-a'), b = await join('gs-b');
  await relocate(a); await relocate(b);
  await enter(b, DEST);
  const { epoch, row } = await enter(a, DEST);
  assert.ok(row);
  peer.sendEvent('ActorHitBy', { ref: R(INDEX), cellKey: DEST, epoch, vphase: row.phase, by: a.id });
  await settle(100);
  peer.sendEvent('ActorDeath', { ref: R(INDEX), cellKey: DEST, epoch, vphase: row.phase, deathNo: 1, killedRecordId: 'brallion' });
  await peer.waitEvent('ContainerSeedAsk');
  peer.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, vphase: row.phase, contents: [{ id: RING, n: 1 }] });
  await settle(200);
  assert.equal(server.world.viewerFacts?.(b.charId, HOME)?.[BRALLION]?.t, 'moved', 'B did not kill him');
  assert.equal((await take(b, 1, RING)).ok, false, 'B took the ring from A\'s kill');
  assert.equal((await take(a, 1, RING)).ok, true);
});

// Finding 1143: HIS BODY LIES WHERE IT FELL. The loot was kept with the cell, but no game was told of a body: at the
// next load of the cell he was nowhere, neither here (dead) nor at home (hidden).
const FELL = { x: 91, y: 104, z: 140, rotZ: 2 };
type World = Awaited<ReturnType<typeof world>>;
type Player = Awaited<ReturnType<World['join']>>;
async function slay(w: World, who: Player, deathNo = 1): Promise<void> {
  const { epoch } = await w.enter(who, DEST);
  const copy = () => w.server.world.variants.inCell(DEST).find((v) => v.refKey === BRALLION && v.state === 'live'
    && v.phase === w.server.world.avatarPhaseKey(w.server.roster.get(who.id)!, DEST));
  await w.peer.waitUntil(() => copy() !== undefined, `the copy ${who.name} meets`);
  const phase = copy()!.phase;
  w.peer.inbox.events.length = 0;
  w.peer.sendEvent('ActorDeath', { ref: R(INDEX), cellKey: DEST, epoch, vphase: phase, deathNo, killedRecordId: 'brallion', killerPlayerId: who.id, ...FELL });
  await w.peer.waitEvent('ContainerSeedAsk');
  w.peer.sendEvent('ContainerOpen', { ref: R(INDEX), cellKey: DEST, vphase: phase, contents: [{ id: RING, n: 1 }, { id: SHIRT, n: 1 }] });
  await settle(300);
}
async function sees(w: World, who: Player, cellKey: string): Promise<{ body: Body | undefined; dead: boolean; hidden: boolean }> {
  let s: Body = {};
  for (const to of [cellKey === DEST ? HOME : DEST, cellKey]) { // the peer holds both already
    who.c.inbox.events.length = 0;
    who.c.sendCellChange(to, 100, 100, 0);
    s = (await who.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === to)).value as Body;
  }
  return { body: (s['foreign'] as Record<string, Body> | undefined)?.[BRALLION], dead: ((s['deaths'] ?? []) as string[]).includes(BRALLION), hidden: ((s['disabled'] ?? []) as string[]).includes(BRALLION) };
}

test('finding 1143: the body of an NPC a quest had moved lies where it fell when the killer comes back, with what is left on it', async (t) => {
  const w = await world(t);
  const a = await w.join('gs-a'), b = await w.join('gs-b');
  await w.relocate(a);
  await slay(w, a);
  assert.equal((await w.take(a, 1, RING)).ok, true);
  assert.deepEqual(await sees(w, a, DEST), { body: { from: HOME, ...FELL }, dead: true, hidden: false });
  assert.equal((await w.take(a, 2, SHIRT)).ok, true, 'and it can still be searched');
  assert.equal((await w.take(a, 3, RING)).ok, false, 'but not twice');
  assert.deepEqual(await sees(w, a, HOME), { body: undefined, dead: false, hidden: true }, 'he does not lie at home as well');
  assert.deepEqual(await sees(w, b, DEST), { body: undefined, dead: false, hidden: false }, 'a stranger sees no body');
  assert.deepEqual(await sees(w, b, HOME), { body: undefined, dead: false, hidden: false }, 'and has him at home');
});

test('finding 1143: who kills him later has their own body, and the first killer keeps theirs', async (t) => {
  const w = await world(t);
  const a = await w.join('gs-a'), b = await w.join('gs-b');
  await w.relocate(a);
  await slay(w, a);
  await sees(w, a, HOME);
  await w.relocate(b);
  await slay(w, b, 2);
  for (const p of [a, b]) assert.equal((await sees(w, p, DEST)).dead, true, `${p.name}'s body`);
});

for (const how of ['Disable', 'SetDelete'] as const) test(`finding 1143: a body a quest's script clears away (${how}) stays away`, async (t) => {
  const w = await world(t);
  const a = await w.join('gs-a');
  await w.relocate(a);
  await slay(w, a);
  assert.equal((await sees(w, a, DEST)).dead, true);
  if (how === 'Disable') a.c.sendEvent('ObjectEnabled', { ref: R(INDEX), cellKey: DEST, enabled: false, script: 'brallionscript' });
  else a.c.sendEvent('ScriptEffect', { ref: R(INDEX), cellKey: DEST, kind: 'setdelete', args: { deleted: true }, script: 'brallionscript' });
  await settle(300);
  assert.equal((await sees(w, a, DEST)).body, undefined);
});
