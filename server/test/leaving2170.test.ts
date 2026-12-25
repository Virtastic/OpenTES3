// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2170: SOMEBODY LEAVES IN THE MIDDLE OF SOMETHING SHARED. Whom do they take with them, and how soon is what they
// held the next one's? Real server, a scripted sim peer: the talk, a walk beside yours, a fight, the last private place of a
// cell, a chest that was asked for, a door and a lever, and the person two friends' scripts asked for at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { CELL, K, PEER_PASS, R, evs, questWorld, settle, type Body } from './questmpworld';

type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const REC = 'twin_uni', SPEAKER = 81, GUIDE = 82, FOE = 83, CHEST = 70, DOOR = 71, LEVER = 72;
let temp = 0;
const at = (recordId: string) => ({ recordId, cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true });
const ask = async (p: Who, recordId = REC): Promise<void> => { p.c.sendEvent('ObjectSpawnRequest', { ...at(recordId), tempId: ++temp }); await settle(120); };
const stands = async (w: World, p: Who, recordId = REC): Promise<number> => {
  const tempId = 1000 + ++temp;
  w.peer.sendEvent('ObjectSpawnRequest', { ...at(recordId), tempId, forId: p.id });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
  await settle(150);
  return net;
};
const until = async (pred: () => boolean, what: string, ms: number): Promise<number> => {
  const t0 = Date.now();
  while (!pred()) { assert.ok(Date.now() - t0 < ms, `${what}, within ${ms} ms`); await settle(25); }
  return Date.now() - t0;
};
const here = (w: World, p: Who): boolean => w.server.roster.inWorld().some((o) => o.id === p.id);
const taken = (p: Who | World, net: number): number => evs('c' in p ? p.c : p.peer, 'ObjectDelete').filter((e) => e['net'] === net).length;
const tag = (w: World, p: Who): unknown => evs(w.peer, 'AvatarOwn').filter((e) => e['id'] === p.id).at(-1)?.['own'];

for (const early of [false, true]) test(`finding 2170: two friends' scripts asked for the same person, and the first one leaves ${early ? 'before' : 'while'} he stands there`, async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo'), cy = await w.join('Cy');
  await w.party(a, b);
  await ask(a);
  await ask(b);
  assert.equal(evs(w.peer, 'QuestSpawn').length, 1, 'one body for the two of them');
  const key = (net: number): string => `n:${net}`;
  let net = early ? 0 : await stands(w, a);
  if (!early) assert.deepEqual([w.server.world.askedForSpawn(a.charId, key(net)), w.server.world.askedForSpawn(b.charId, key(net))], [true, true]);
  a.c.close();
  await until(() => !here(w, a), 'Ada is gone', 5000);
  if (early) net = await stands(w, a);
  await settle(4500); // two passes of the server
  assert.deepEqual([taken(b, net), taken(w, net)], [0, 0], 'he is Bo\'s now: his script does not ask again');
  assert.equal(evs(b.c, 'ObjectPlace').filter((e) => e['netId'] === net).length, 1, 'and on Bo\'s screen');
  assert.equal(evs(cy.c, 'ObjectPlace').filter((e) => e['netId'] === net).length, 0, 'nobody else\'s');
  assert.equal(tag(w, b), `own:${a.charId}`, 'the simulator lets the two meet: the body keeps the tag it was made with');
  assert.equal(w.server.world.askedForSpawn(b.charId, key(net)), true);

  const back = await w.join('Ada', true); // in time: he is there for both
  await until(() => evs(back.c, 'ObjectPlace').some((e) => e['netId'] === net) || JSON.stringify(evs(back.c, 'WorldCellState')).includes(`"netId":${net}`), 'Ada finds him where he was', 5000);
  assert.equal(w.server.world.askedForSpawn(a.charId, key(net)), true, 'and he is still the one her script sent for');
  back.c.close();
  b.c.close();
  await until(() => taken(w, net) > 0, 'with both of them gone he goes too', 8000);
});

test('finding 2170: a friend who had asked for nobody keeps nobody', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  await ask(a);
  const net = await stands(w, a);
  a.c.close();
  await until(() => taken(b, net) > 0, 'he was Ada\'s alone', 5000);
});

test('finding 2170: of three friends each keeps him, whoever leaves; what he conjures up is seen by whoever sees him', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo'), d = await w.join('Dee');
  await w.party(a, b);
  await w.party(a, d);
  for (const p of [a, b, d]) await ask(p);
  assert.equal(evs(w.peer, 'QuestSpawn').length, 1, 'one body for the three');
  const net = await stands(w, a);
  a.c.close();
  await until(() => !here(w, a), 'Ada is gone', 5000);
  await settle(6500); // the party has another leader, or each their own world again
  assert.deepEqual([b, d].map((p) => taken(p, net)), [0, 0], 'neither loses him');
  assert.deepEqual([b, d].map((p) => tag(w, p)), [`own:${a.charId}`, `own:${a.charId}`], 'and he can meet both');
  const tempId = 5000 + ++temp;
  w.peer.sendEvent('ObjectSpawnRequest', { ...at('scamp'), tempId, phases: [`own:${a.charId}`] });
  const scamp = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
  await settle(4500);
  assert.deepEqual([b, d].map((p) => evs(p.c, 'ObjectPlace').filter((e) => e['netId'] === scamp).length), [1, 1], 'no invisible attacker');
  assert.equal(taken(w, scamp), 0);
  b.c.close();
  await until(() => !here(w, b), 'Bo is gone', 5000);
  await settle(4500);
  assert.deepEqual([taken(d, net), taken(w, net)], [0, 0], 'Dee has him still');
  d.c.close();
  await until(() => taken(w, net) > 0 && taken(w, scamp) > 0, 'all gone', 8000);
});

test('finding 2170: a friend who asks right after the first one has left, and taken him along, gets one of their own', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  await ask(a);
  const net = await stands(w, a);
  a.c.close();
  await until(() => taken(w, net) > 0, 'he went with Ada', 5000);
  await ask(b);
  assert.equal(evs(w.peer, 'QuestSpawn').length, 2, 'and another is sent for');
});

test('finding 2170: asked for by both while the simulator was away, and the first one leaves: one comes, not two', async (t) => {
  const w = await questWorld(t, {}, { storyKills: { [REC]: [{ quest: 'q', index: 10, source: 'script:x' } as never] }, config: { sharing: { scriptClasses: true } } });
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  w.server.world.simExpected = () => true;
  w.peer.close();
  await settle(400);
  await ask(a);
  await ask(b);
  a.c.close();
  await until(() => !here(w, a), 'Ada is gone', 5000);
  const next = await TestClient.simPeer(w.server.port, PEER_PASS, 'simpeer-two');
  t.after(() => next.close());
  next.sendCellChange(CELL, 4096, 4096, 0);
  await until(() => evs(next, 'QuestSpawn').length > 0, 'the new one is asked', 8000);
  await settle(4500);
  assert.equal(evs(next, 'QuestSpawn').length, 1);
});

test('finding 2170: nobody inherits the one sent to a stranger, or to a friend another time, though they had one of their own', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo'), cy = await w.join('Cy');
  await w.party(a, b);
  await ask(a);
  await ask(b);
  const both = await stands(w, a);
  await ask(cy);
  const cys = await stands(w, cy);
  w.server.world['recentScriptSpawns'].clear(); // five seconds later
  await ask(a);
  const adas = await stands(w, a);
  assert.deepEqual([both, adas].map((n) => w.server.world.askedForSpawn(b.charId, `n:${n}`)), [true, false]);
  cy.c.close();
  a.c.close();
  await until(() => taken(w, cys) > 0 && taken(w, adas) > 0, 'theirs go with them', 5000);
  await settle(2500);
  assert.equal(taken(w, both), 0, 'the one for both stays with Bo');
  assert.equal(evs(b.c, 'ObjectPlace').filter((e) => e['netId'] === cys).length, 0);
});

test('finding 2170: whoever left before he stood is still owed their own', async (t) => {
  const w = await questWorld(t, {}, { storyKills: { [REC]: [{ quest: 'q', index: 10, source: 'script:x' } as never] }, config: { sharing: { scriptClasses: true } } });
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  await ask(a);
  await ask(b);
  a.c.close();
  await until(() => !here(w, a), 'Ada is gone', 5000);
  await stands(w, a);
  await w.server.flush();
  const owed = (p: Who) => Object.keys(w.server.playerStore.getCached(p.charId)?.owedSpawns ?? {});
  assert.deepEqual(owed(b), [REC]);
  await w.join('Ada', true);
  assert.deepEqual(owed(a), [REC]);
});

test('finding 2170: what somebody held is the next one\'s as soon as they are gone', async (t) => {
  const w = await questWorld(t, { [SPEAKER]: 'npc81', [GUIDE]: 'npc82', [FOE]: 'npc83' });
  const a = await w.join('Ada'), b = await w.join('Bo');
  w.peer.sendEvent('ActorSnapshot', { cellKey: CELL, epoch: w.epoch, actors: [SPEAKER, GUIDE, FOE].map((i) => ({ ref: R(i), x: 4100, y: 4100, z: 0, rotZ: 0 })) });
  await settle(300);
  const holds = (i: number) => evs(w.peer, 'ActorAI').filter((e) => e['hold'] !== undefined && JSON.stringify(e['ref']) === JSON.stringify(R(i)));
  const talk = async (p: Who, i: number): Promise<unknown> => { p.c.sendEvent('DialogueLock', { ref: R(i), cellKey: CELL, want: true }); await settle(150); return evs(p.c, 'DialogueLockResult').at(-1)?.['granted']; };
  const follow = async (p: Who): Promise<void> => { await talk(p, GUIDE); p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(GUIDE), follow: p.id }); await settle(200); };
  await follow(a);
  await follow(b); // two walks, side by side
  const walkOf = (p: Who) => w.server.world.variants.inCell(CELL).find((v) => v.refKey === K(GUIDE) && v.follow === p.id && v.state === 'live');
  assert.ok(walkOf(a) && walkOf(b), 'each walks with their own');
  const mine = walkOf(b)!.phase;
  assert.equal(await w.blow(a, FOE), 'forked');
  a.c.sendEvent('ObjectLock', { ref: R(DOOR), cellKey: CELL, hand: true });
  a.c.sendEvent('DoorState', { ref: R(DOOR), cellKey: CELL, open: true });
  a.c.sendEvent('ScriptActivate', { ref: R(LEVER), cellKey: CELL });
  a.c.sendEvent('ContainerOpen', { ref: R(CHEST), cellKey: CELL, contents: [{ id: 'gem', n: 1 }] }); // the simulator does not answer in time
  assert.equal(await talk(a, SPEAKER), true);
  assert.equal(holds(SPEAKER).at(-1)?.['hold'], true, 'he stands still for Ada');
  a.c.close();
  await until(() => holds(SPEAKER).at(-1)?.['hold'] === false, 'and is let go when Ada is gone', 1000);

  assert.equal(await talk(b, SPEAKER), true, 'he answers Bo');
  assert.equal(holds(SPEAKER).at(-1)?.['by'], b.id);
  assert.equal(await w.blow(b, FOE), 'forked', 'Bo\'s own fight with the enemy');
  assert.equal(w.server.world.variants.inCell(CELL).filter((v) => v.refKey === K(FOE) && v.phase === w.server.phases.keyOf(b.charId, CELL)).length, 1);
  b.c.sendEvent('ScriptActivate', { ref: R(LEVER), cellKey: CELL });
  b.c.sendEvent('ContainerOpen', { ref: R(CHEST), cellKey: CELL, contents: [{ id: 'gem', n: 1 }] });
  await settle(150);
  assert.equal(evs(w.peer, 'ScriptActivate').at(-1)?.['by'], b.id, 'the lever hears Bo');
  w.peer.sendEvent('ContainerOpen', { ref: R(CHEST), cellKey: CELL, contents: [{ id: 'gem', n: 1 }] });
  await until(() => evs(b.c, 'ContainerState').length > 0, 'the chest opens for Bo', 2000);
  assert.deepEqual(evs(b.c, 'ContainerState').at(-1)?.['items'], [{ id: 'gem', n: 1 }]);
  await settle(4500);
  const still = walkOf(b);
  assert.ok(still, 'Bo\'s own walk goes on');
  assert.ok(mine && still.phase === w.server.phases.keyOf(b.charId, CELL), 'in Bo\'s own world');
  assert.equal(w.fact(b, SPEAKER), undefined, 'nothing of Ada\'s sticks to Bo');
});

test('finding 2170: the last private place of a cell: free within two passes of its holder\'s going', async (t) => {
  const FULL = 16;
  const w = await questWorld(t, Object.fromEntries(Array.from({ length: FULL + 1 }, (_, i) => [100 + i, `npc${i}`])),
    { config: { limits: { harness: true, maxConnsPerIp: 1000, loginPerMinPerIp: 100_000 } } });
  const all: Who[] = [];
  for (let i = 0; i <= FULL; i++) all.push(await w.join(`Fighter${String.fromCharCode(65 + i)}`));
  const last = all[FULL]!;
  for (let i = 0; i < FULL; i++) assert.equal(await w.blow(all[i]!, 100 + i), 'forked', `fight ${i + 1}`);
  assert.notEqual(await w.blow(last, 100 + FULL), 'forked', 'the seventeenth finds no place');
  all[3]!.c.close();
  const t0 = Date.now();
  let got = '';
  while (got !== 'forked' && Date.now() - t0 < 10_000) { await settle(250); got = await w.blow(last, 100 + FULL); }
  assert.equal(got, 'forked');
  const ms = Date.now() - t0;
  t.diagnostic(`free after ${ms} ms`);
  assert.ok(ms < 6000, `${ms} ms`);
});
