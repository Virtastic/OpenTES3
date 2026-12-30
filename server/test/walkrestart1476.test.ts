// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1476: THE SERVER RESTARTS IN THE MIDDLE OF A WALK. A quest script on the player's page sends somebody walking
// and polls GetAiPackageDone. The order, the player's own copy, its place and who waits were all in memory. The script waited
// for good (the simulator alone: finding 2001, simorders2001.test.ts; here with ten legs and two friends, finding 1475 with it): Uryn Maren (CO_6 40), Fargoth (MS_Lookout 20), the court before Karrod's duel (TR_Champion 70).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { WalkOrders, type WalkOrdersDeps } from '../src/core/walkorders';
import type { PlayerDoc } from '../src/persist/playerstore';
import type { Player } from '../src/core/players';
import { questWorld, CELL, K, PEER_PASS, R, evs, settle, type Body } from './questmpworld';

const URYN = 200, LEGS = 10;
const at = (leg: number) => ({ x: 1000 + leg * 300, y: 2000 + leg * 100, z: 100 });
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
type Sim = { c: TestClient; epoch: number };

const open = async (t: test.TestContext, more: { dataDir?: string; peerName?: string } = {}, scriptClasses = true) => {
  const w = await questWorld(t, { [URYN]: 'uryn maren' }, { ...more,
    config: { sharing: { scriptClasses }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  w.server.world.acceptScriptOrders = scriptClasses;
  w.server.world.simExpected = () => true;
  return { w, sim: { c: w.peer, epoch: w.epoch } as Sim };
};
const orders = (s: Sim) => evs(s.c, 'ScriptOrder').filter((o) => o['kind'] === 'ai' && (o['args'] as Body)['package'] === 'travel');
const legOf = (o: Body) => ((o['args'] as { x: number }).x - 1000) / 300;
const told = (p: Who) => evs(p.c, 'ActorAI').filter((e) => e['done'] === true).length;
const say = (p: Who, args: Body) => p.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(URYN), script: 'colonyuryn', args: { ...args, order: true } as never });
const order = (p: Who, leg: number) => say(p, { package: 'travel', ...at(leg) });
const arrive = (s: Sim, o: Body) => s.c.sendEvent('ActorAI', { cellKey: CELL, epoch: s.epoch, ref: o['ref'] as never, done: true, ...(o['vphase'] ? { vphase: o['vphase'] as string } : {}) });
/** The simulator says where the copy is just now (its 5 s snapshot). */
const stands = (s: Sim, o: Body, x: number, y: number) =>
  s.c.sendEvent('ActorSnapshot', { cellKey: CELL, epoch: s.epoch, actors: [], copies: [{ ref: R(URYN), vphase: o['vphase'] as string, x, y, z: 100, rotZ: 1 }] } as never);
/** What the simulator was last told of the copy. */
const row = (s: Sim) => evs(s.c, 'WorldCellState').filter((b) => b['cellKey'] === CELL && b['variants'] !== undefined).map((b) => (b['variants'] as Body[])[0]!).at(-1);

/** The simulator is gone (a crash) and a new one comes. */
async function newSim(t: test.TestContext, w: World, old: Sim, name: string): Promise<Sim> {
  old.c.close();
  await settle(300);
  const c = await TestClient.simPeer(w.server.port, PEER_PASS, name);
  t.after(() => c.close());
  c.sendCellChange(CELL, 4096, 4096, 0);
  const epoch = ((await c.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
  return { c, epoch };
}

/** One leg: ordered by each of `who`, one order for the one body, nobody hears "arrived" before he is there, then each once. */
async function leg(s: Sim, n: number, who: Who[], during?: (o: Body) => Promise<void>): Promise<void> {
  const sent = orders(s).length, before = who.map(told);
  for (const [i, p] of who.entries()) {
    order(p, n);
    if (i === 0) await s.c.waitUntil(() => orders(s).length === sent + 1, `leg ${n} reaches the simulator`, 4000);
  }
  await settle(80);
  assert.equal(orders(s).length, sent + 1, `leg ${n}: one body, one order`);
  assert.deepEqual(who.map(told), before, `leg ${n}: he is on his way`);
  const o = orders(s).at(-1)!;
  if (during) return during(o);
  await there(s, n, o, who);
}
async function there(s: Sim, n: number, o: Body, who: Who[]): Promise<void> {
  const before = who.map(told);
  arrive(s, o);
  for (const [i, p] of who.entries()) await p.c.waitUntil(() => told(p) > before[i]!, `leg ${n}: ${p.name} hears that he is there`, 4000);
  await settle(80);
  assert.deepEqual(who.map(told), before.map((x) => x + 1), `leg ${n}: once each`);
}
/** After a restart: leg `n` is said to `s` once, for the copy, and nobody is told that he is there. */
async function saidAgain(s: Sim, n: number, who: Who[]): Promise<Body> {
  const before = who.map(told);
  await s.c.waitUntil(() => orders(s).length > 0, `leg ${n} is said to the new simulator`, 12_000);
  await settle(5000); // two more passes of the server
  assert.deepEqual(orders(s).map(legOf), [n], 'the leg he was on, once');
  const o = orders(s)[0]!;
  assert.ok(o['vphase'], 'to their own copy');
  assert.deepEqual(who.map(told), before, 'he has to walk it first');
  return o;
}

test('findings 1475 and 2001: the simulator restarts on the fifth of ten legs, two friends watching: he walks on from there', async (t) => {
  const { w, sim } = await open(t);
  const a = await w.join('Ana'), b = await w.join('Bo');
  await w.party(a, b);
  let s = sim;
  for (let n = 0; n < LEGS; n++) await leg(s, n, n % 2 ? [b, a] : [a, b], n !== 4 ? undefined : async (o) => {
    stands(s, o, 2100, 2350);
    await settle(200);
    s = await newSim(t, w, s, 'simpeer-second');
    const again = await saidAgain(s, 4, [a, b]);
    assert.deepEqual([(row(s)?.['pose'] as Body)?.['x'], (row(s)?.['pose'] as Body)?.['y']], [2100, 2350], 'from where he stood');
    await there(s, 4, again, [a, b]);
  });
});

test('finding 1476: the server and the simulator restart on the fifth of ten legs, two friends watching: he walks on from there', async (t) => {
  let { w, sim: s } = await open(t);
  let a = await w.join('Ana'), b = await w.join('Bo');
  await w.party(a, b);
  for (let n = 0; n < LEGS; n++) await leg(s, n, n % 2 ? [b, a] : [a, b], n !== 4 ? undefined : async (o) => {
    stands(s, o, 2100, 2350);
    await settle(4500); // the server's pass files where he is
    a.c.close(); b.c.close(); s.c.close();
    await w.close();
    ({ w, sim: s } = await open(t, { dataDir: w.dataDir, peerName: 'simpeer-second' }));
    a = await w.join('Ana', true); b = await w.join('Bo', true);
    const again = await saidAgain(s, 4, [a, b]);
    assert.deepEqual([(row(s)?.['pose'] as Body)?.['x'], (row(s)?.['pose'] as Body)?.['y']], [2100, 2350], 'from where he stood');
    await there(s, 4, again, [a, b]);
  });
});

test('finding 1476: he had arrived and the script had not heard it when the server went down: told at the login, and he is not sent again', async (t) => {
  const { w, sim } = await open(t);
  const a = await w.join('Ana');
  await leg(sim, 0, [a]);
  await settle(2500);
  a.c.close(); sim.c.close();
  await w.close();
  const { w: w2, sim: s2 } = await open(t, { dataDir: w.dataDir, peerName: 'simpeer-second' });
  const back = await w2.join('Ana', true); // its script was filed a moment before the answer
  await back.c.waitUntil(() => told(back) === 1, 'the arrival is told to the new page', 6000);
  await settle(4500);
  assert.equal(told(back), 1);
  assert.deepEqual(orders(s2), [], 'he is there: nothing is said to the simulator');
  await leg(s2, 1, [back]); // and the next leg is a leg like any other
});

test('finding 1476: their script gives the order itself after the restart, or the walk was over: no second order', async (t) => {
  const { w, sim } = await open(t);
  const a = await w.join('Ana');
  await leg(sim, 0, [a], async () => {
    await settle(2500);
    a.c.close(); sim.c.close();
    await w.close();
    const { w: w2, sim: s2 } = await open(t, { dataDir: w.dataDir, peerName: 'simpeer-second' });
    const back = await w2.join('Ana', true);
    order(back, 0); // its script was filed a moment before it gave the order
    const again = await saidAgain(s2, 0, [back]);
    await there(s2, 0, again, [back]);
    say(back, { package: 'wander', range: 512, duration: 5, x: 0, y: 0, z: 0 }); // the last line of every such script: home
    await settle(2500);
    const s3 = await newSim(t, w2, s2, 'simpeer-third');
    await settle(5000);
    assert.deepEqual(orders(s3), [], 'the walk is over');
    assert.equal(told(back), 1);
  });
});

test('finding 1476: with script classes off, where the walk comes as a claim of the page: it is given again too', async (t) => {
  const { w, sim } = await open(t, {}, false);
  const a = await w.join('Ana');
  a.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(URYN), travel: at(3) });
  await sim.c.waitUntil(() => evs(sim.c, 'ActorAI').some((e) => e['travel']), 'the walk reaches the simulator', 4000);
  await settle(2500);
  a.c.close(); sim.c.close();
  await w.close();
  const { w: w2, sim: s } = await open(t, { dataDir: w.dataDir, peerName: 'simpeer-second' }, false);
  const back = await w2.join('Ana', true);
  await there(s, 3, await saidAgain(s, 3, [back]), [back]);
});

test('finding 1476: the players are back before the simulator is: he is told when it comes, and only the last word', async (t) => {
  const { w, sim } = await open(t);
  const a = await w.join('Ana'), b = await w.join('Stranger');
  await leg(sim, 0, [a], async () => {
    order(b, 7); // the stranger's own copy
    await sim.c.waitUntil(() => orders(sim).length === 2, 'the stranger\'s walk', 4000);
    await settle(2500);
    a.c.close(); b.c.close(); sim.c.close();
    await w.close();
    const { w: w2, sim: s2 } = await open(t, { dataDir: w.dataDir, peerName: 'simpeer-second' });
    s2.c.close();
    await settle(300);
    const back = await w2.join('Ana', true), other = await w2.join('Stranger', true);
    await settle(2500);
    order(back, 1); // its script was a step further than its record
    await settle(2500);
    const s3 = await newSim(t, w2, s2, 'simpeer-third');
    await s3.c.waitUntil(() => orders(s3).length >= 2, 'both walks are said', 12_000);
    await settle(5000);
    assert.deepEqual(orders(s3).map(legOf).sort(), [1, 7], 'each their own, once, and not the leg before');
    assert.notEqual(orders(s3)[0]!['vphase'], orders(s3)[1]!['vphase'], 'to two copies');
    await there(s3, 1, orders(s3).find((o) => legOf(o) === 1)!, [back]);
    assert.equal(told(other), 0, 'the stranger\'s is still on his way');
  });
});

/** What became of the walk before the server went down, and nobody is sent on it, or told that he is there, afterwards. */
const since: [string, (p: Who, s: Sim, o: Body) => void][] = [
  ['has joined the player', (p) => say(p, { package: 'follow', target: 'player' })],
  ['was sent home', (p) => say(p, { package: 'wander', range: 512, duration: 5, x: 0, y: 0, z: 0 })],
  ['was stopped where he stood', (p) => say(p, { package: 'wander', range: 0, duration: 0, x: 0, y: 0, z: 0 })],
  ['has died', (p, s, o) => s.c.sendEvent('ActorDeath', { cellKey: CELL, epoch: s.epoch, ref: o['ref'] as never, deathNo: 1, killedRecordId: 'uryn maren', killerPlayerId: p.id, vphase: o['vphase'] as string })],
];
for (const [what, then] of since) test(`finding 1476: who was on the way and ${what} before the server went down is not sent again`, async (t) => {
  const { w, sim } = await open(t);
  const a = await w.join('Ana');
  await leg(sim, 4, [a], async (o) => {
    await settle(2500);
    then(a, sim, o);
    await settle(2500);
    a.c.close(); sim.c.close();
    await w.close();
    const { w: w2, sim: s2 } = await open(t, { dataDir: w.dataDir, peerName: 'simpeer-second' });
    const back = await w2.join('Ana', true);
    await settle(8000);
    assert.deepEqual(orders(s2).map(legOf), []);
    assert.equal(told(back), 0);
  });
});

test('finding 1476: somebody who follows the player since (a line of dialogue, which is no order) is not sent away after the restart', () => {
  const walk = { cell: CELL, args: { package: 'travel', ...at(4) } }, WALKER = K(URYN + 1);
  const doc: PlayerDoc = { walkOrders: { [K(URYN)]: walk, [WALKER]: walk }, escortWaits: { [K(URYN)]: { home: CELL } } };
  const p = { id: 1, charId: 'ana', name: 'Ana', inWorld: true, cellKey: CELL } as unknown as Player, again: string[] = [];
  const deps: WalkOrdersDeps = { online: () => [p], doc: () => doc, update: (_c, fn) => fn(doc), holder: () => 9, sees: () => true,
    place: () => undefined, wait: () => undefined, gone: () => false, over: () => assert.fail('nobody arrived'), again: (_p, o) => { again.push(o.ref.key); } };
  new WalkOrders(deps).sweep();
  assert.deepEqual(again, [WALKER], 'only the one who was on the way');
  assert.deepEqual(Object.keys(doc.walkOrders!), [WALKER], 'the escort is what counts for the other');
});

test('finding 1476: a walk that no simulator takes is offered five times, not for good; one who is gone for them is forgotten', () => {
  const doc: PlayerDoc = { walkOrders: { [K(URYN)]: { cell: CELL, args: { package: 'travel', ...at(4) } } } };
  const p = { id: 1, charId: 'ana', name: 'Ana', inWorld: true, cellKey: CELL } as unknown as Player;
  let again = 0, gone = false;
  const w = new WalkOrders({ online: () => [p], doc: () => doc, update: (_c, fn) => fn(doc), holder: () => 9, sees: () => true,
    place: () => undefined, wait: () => undefined, gone: () => gone, over: () => assert.fail('nobody arrived'), again: () => { again++; } });
  for (let i = 0; i < 100; i++) w.sweep(1_000_000 + i * 2000);
  assert.equal(again, 5);
  assert.ok(doc.walkOrders?.[K(URYN)], 'it stays on record: the next server may be luckier');
  gone = true;
  w.sweep(2_000_000);
  assert.equal(doc.walkOrders, undefined);
});

// Finding 2509: MEHRA MILO, SENT TO THE BACK OF THE LIBRARY BY HER OWN LINE. Since finding 2465 she walks herself, not as a copy, and only
// a copy's walk was kept: after a restart on her way she stood at home and said "follow me" until somebody new came to her.
const MEHRA = 210;
const library = async (t: test.TestContext, more: { dataDir?: string; peerName?: string } = {}) => {
  const w = await questWorld(t, { [MEHRA]: 'mehra milo' }, { ...more,
    config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } },
    tables: { 'script-classes.json': { MehraMiloScript: { run: 'world', why: ['world-only', 'self-kept'], attachedTo: ['mehra milo'] } } } });
  w.server.world.acceptScriptOrders = true;
  w.server.world.simExpected = () => true;
  return { w, sim: { c: w.peer, epoch: w.epoch } as Sim };
};
/** Every walk of hers this simulator was told of, by whichever road. */
const herWalks = (s: Sim): Body[] => [...evs(s.c, 'ActorAI').filter((e) => e['travel']), ...orders(s)];
const follow = async (p: Who): Promise<void> => { // her line "follow me", heard in a conversation
  p.c.sendEvent('DialogueLock', { cellKey: CELL, ref: R(MEHRA), want: true });
  await p.c.waitEvent('DialogueLockResult');
  p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(MEHRA), travel: { x: 5000, y: 5000, z: 0 } as never });
  await settle();
  p.c.sendEvent('DialogueLock', { cellKey: CELL, ref: R(MEHRA), want: false });
};
const sheIsThere = (s: Sim) => s.c.sendEvent('ActorAI', { cellKey: CELL, epoch: s.epoch, ref: R(MEHRA), done: true });

test('finding 2509: the server restarts while Mehra Milo is on her way: she is sent on, herself, and not again once she is there', async (t) => {
  let { w, sim: s } = await library(t);
  let a = await w.join('Ana');
  const restart = async (name: string): Promise<void> => {
    a.c.close(); s.c.close();
    await w.close();
    ({ w, sim: s } = await library(t, { dataDir: w.dataDir, peerName: name }));
    a = await w.join('Ana', true);
  };
  await follow(a);
  await s.c.waitUntil(() => herWalks(s).length === 1, 'she goes', 4000);
  assert.equal(herWalks(s)[0]!['vphase'], undefined, 'no copy');
  await settle(2500);
  await restart('simpeer-second');
  await s.c.waitUntil(() => herWalks(s).length > 0, 'the new simulator is told', 12_000);
  await settle(5000); // two more passes of the server
  assert.equal(herWalks(s).length, 1, 'once');
  const again = herWalks(s)[0]!;
  assert.equal(again['vphase'], undefined, 'it is she who walks');
  assert.deepEqual([(again['args'] as Body)['x'], (again['args'] as Body)['y']], [5000, 5000], 'to the same place');
  sheIsThere(s);
  await settle(4500); // the server's pass files that she is there
  await restart('simpeer-third');
  await settle(9000);
  assert.deepEqual(herWalks(s), [], 'she has been there: she is not sent again');
});

test('finding 2509: two friends she asked to follow, one simulator lost: one walk for the next one', async (t) => {
  const { w, sim } = await library(t);
  const a = await w.join('Ana'), b = await w.join('Bo');
  await follow(a);
  await follow(b);
  await sim.c.waitUntil(() => herWalks(sim).length > 0, 'she goes', 4000);
  const s = await newSim(t, w, sim, 'simpeer-second');
  await s.c.waitUntil(() => herWalks(s).length > 0, 'the new simulator is told', 12_000);
  await settle(5000);
  assert.equal(herWalks(s).length, 1, 'one body, one walk');
});
