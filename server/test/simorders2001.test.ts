// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2001: WHAT A QUEST SCRIPT TOLD AN NPC DOES NOT DIE WITH THE SIMULATOR. A script says it once (walk
// there, cast this) and waits, a walk until GetAiPackageDone. The simulator that heard it crashed, or none was up at that
// moment: nobody told the next one, and the quest stood for good. Real server, two scripted sim peers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { questWorld, CELL, PEER_PASS, R, evs, settle, type Body } from './questmpworld';

const FARGOTH = 200, HUNTER = 201;
const LEG = { package: 'travel', x: 5000, y: 5000, z: 0 };

async function town(t: test.TestContext) {
  const w = await questWorld(t, { [FARGOTH]: 'fargoth', [HUNTER]: 'skaal_hunter' }, {
    config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  w.server.world.acceptScriptOrders = true;
  w.server.world.simExpected = () => true;
  const { WorldState } = await import('../src/core/worldstate');
  const was = WorldState.TELL_AFTER_MS; WorldState.TELL_AFTER_MS = 50; t.after(() => { WorldState.TELL_AFTER_MS = was; });
  type Who = Awaited<ReturnType<typeof w.join>>;
  const say = (p: Who, kind: string, args: Body, index = FARGOTH) =>
    p.c.sendEvent('ScriptEffect', { kind, cellKey: CELL, ref: R(index), script: 'lookoutscript', args: { ...args, order: true } as never });
  const heard = (peer: TestClient, kind: string) => evs(peer, 'ScriptOrder').filter((o) => o['kind'] === kind);
  const arrive = (peer: TestClient, epoch: number, o: Body) => peer.sendEvent('ActorAI', { cellKey: CELL, epoch, ref: o['ref'] as never, done: true, ...(o['vphase'] ? { vphase: o['vphase'] as string } : {}) });
  /** The simulator dies; the next one comes. */
  const dies = async () => { w.peer.close(); await settle(300); assert.equal(w.server.world.holderOf(CELL), undefined); };
  const next = async () => {
    const peer = await TestClient.simPeer(w.server.port, PEER_PASS, 'simpeer-two');
    t.after(() => peer.close());
    peer.sendCellChange(CELL, 4096, 4096, 0);
    const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
    return { peer, epoch };
  };
  const pass = async () => { for (let i = 0; i < 3; i++) { w.server.world.sweepOrders(); await settle(120); } };
  return { ...w, say, heard, arrive, dies, next, pass };
}

test('finding 2001: the simulator dies in the middle of a walk: the next one is told the walk, once, and the script hears of the arrival', async (t) => {
  const h = await town(t);
  const a = await h.join('Watcher');
  h.say(a, 'ai', LEG);
  await h.peer.waitUntil(() => h.heard(h.peer, 'ai').length === 1, 'he walks', 4000);
  await h.pass();
  assert.equal(h.heard(h.peer, 'ai').length, 1, 'the simulator that has it is not told again');
  await h.dies();
  const { peer, epoch } = await h.next();
  await h.pass();
  const got = h.heard(peer, 'ai');
  assert.equal(got.length, 1, 'told once');
  assert.equal((got[0]!['args'] as Body)['x'], 5000);
  assert.equal(got[0]!['by'], a.id);
  assert.ok(got[0]!['vphase'], 'it is their own copy that walks');
  h.arrive(peer, epoch, got[0]!);
  await a.c.waitUntil(() => evs(a.c, 'ActorAI').some((e) => e['done'] === true), 'the script hears that he is there', 4000);
});

for (const how of ['order', 'claim']) test(`finding 2062: a sneaking walk is told to the next simulator as a sneaking one (${how})`, async (t) => {
  const h = await town(t);
  const a = await h.join('Watcher');
  if (how === 'order') h.say(a, 'ai', { ...LEG, sneak: true });
  else a.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(FARGOTH), travel: { x: 5000, y: 5000, z: 0, sneak: true } } as never); // script classes off
  await h.peer.waitUntil(() => h.heard(h.peer, 'ai').length + evs(h.peer, 'ActorAI').filter((e) => e['travel']).length === 1, 'he walks', 4000);
  await h.dies();
  const { peer } = await h.next();
  await h.pass();
  assert.deepEqual(h.heard(peer, 'ai').map((o) => (o['args'] as Body)['sneak']), [true]);
});

test('finding 2001: a walk that was over is not walked again', async (t) => {
  const h = await town(t);
  const a = await h.join('Watcher');
  h.say(a, 'ai', LEG);
  await h.peer.waitUntil(() => h.heard(h.peer, 'ai').length === 1, 'he walks', 4000);
  h.arrive(h.peer, h.epoch, h.heard(h.peer, 'ai')[0]!);
  await a.c.waitUntil(() => evs(a.c, 'ActorAI').some((e) => e['done'] === true), 'arrived', 4000);
  await h.dies();
  const { peer } = await h.next();
  await h.pass();
  assert.equal(h.heard(peer, 'ai').length, 0);
});

test('finding 2001: what the script says while no simulator is up is told to the next one, in its order, each thing once', async (t) => {
  const h = await town(t);
  const a = await h.join('Watcher');
  await h.dies();
  h.say(a, 'cast', { spell: 'fireball', target: 'player' }, HUNTER);
  h.say(a, 'ai', { ...LEG, x: 4500 });
  h.say(a, 'ai', LEG);
  await settle(200);
  await h.pass();
  const { peer } = await h.next();
  await h.pass();
  assert.equal(h.heard(peer, 'cast').length, 1, 'the cast');
  assert.deepEqual(h.heard(peer, 'ai').map((o) => (o['args'] as Body)['x']), [5000], 'the last word on where to go');
  await h.pass();
  assert.equal(evs(peer, 'ScriptOrder').length, 2, 'and nothing twice');
});

test('finding 2001: two friends wait for the same walk: the next simulator is told once, and both hear of the arrival', async (t) => {
  const h = await town(t);
  const a = await h.join('Watcher'), b = await h.join('Friend');
  await h.party(a, b);
  h.say(a, 'ai', LEG);
  await h.peer.waitUntil(() => h.heard(h.peer, 'ai').length === 1, 'he walks', 4000);
  h.say(b, 'ai', LEG); // dropped as the repeat it is (finding 1475)
  await settle(200);
  assert.equal(h.heard(h.peer, 'ai').length, 1);
  await h.dies();
  const { peer, epoch } = await h.next();
  await h.pass();
  assert.equal(h.heard(peer, 'ai').length, 1, 'told once');
  h.arrive(peer, epoch, h.heard(peer, 'ai')[0]!);
  for (const p of [a, b]) await p.c.waitUntil(() => evs(p.c, 'ActorAI').some((e) => e['done'] === true), `${p.name} hears it`, 4000);
});

const ai = (h: Body[]) => h.map((o) => `${(o['args'] as Body)['package']}:${(o['args'] as Body)['x'] ?? ''}`);
test('finding 2001, from the review: said anew to the next simulator, the word from the gap is out of date (a walk)', async (t) => {
  const h = await town(t); const a = await h.join('Watcher');
  await h.dies();
  h.say(a, 'ai', { ...LEG, x: 4500 }); await settle(200); await h.pass();
  const { peer } = await h.next();
  h.say(a, 'ai', LEG);
  await peer.waitUntil(() => h.heard(peer, 'ai').length === 1, 'B', 4000);
  await h.pass();
  assert.deepEqual(ai(h.heard(peer, 'ai')), ['travel:5000']);
});
test('finding 2001, from the review: a fight begun in the gap and called off since does not begin again', async (t) => {
  const h = await town(t); const a = await h.join('Watcher');
  await h.dies();
  h.say(a, 'combat', { on: true, target: 'player' }, HUNTER); await settle(200); await h.pass();
  const { peer } = await h.next();
  h.say(a, 'combat', { on: false }, HUNTER);
  await peer.waitUntil(() => h.heard(peer, 'combat').length === 1, 'off', 4000);
  await h.pass();
  assert.deepEqual(h.heard(peer, 'combat').map((o) => (o['args'] as Body)['on']), [false]);
});
for (const idx of [FARGOTH, HUNTER]) test(`finding 2001, from the review: who was sent on a walk and goes with the player by now stays with them (${idx})`, async (t) => {
  const h = await town(t); const a = await h.join('Watcher');
  h.say(a, 'ai', LEG, idx);
  await h.peer.waitUntil(() => h.heard(h.peer, 'ai').length === 1, 'walks', 4000);
  h.say(a, 'ai', { package: 'follow', target: 'player' }, idx);
  await settle(400);
  await h.dies();
  const { peer } = await h.next();
  await h.pass();
  assert.deepEqual(ai(h.heard(peer, 'ai')).filter((x) => x.startsWith('travel')), []);
});
test('finding 2001, from the review: who died on the walk is not sent on it again, nor asked for at every pass', async (t) => {
  const h = await town(t); const a = await h.join('Watcher');
  h.say(a, 'ai', LEG, HUNTER);
  await h.peer.waitUntil(() => h.heard(h.peer, 'ai').length === 1, 'walks', 4000);
  const o = h.heard(h.peer, 'ai')[0]!;
  h.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: h.epoch, ref: o['ref'] as never, deathNo: 1, killedRecordId: 'skaal_hunter', killerPlayerId: a.id, ...(o['vphase'] ? { vphase: o['vphase'] as string } : {}) });
  await settle(300);
  await h.dies();
  const { peer } = await h.next();
  for (let i = 0; i < 3; i++) await h.pass();
  assert.deepEqual(ai(h.heard(peer, 'ai')), []);
});
test('finding 2001, from the review: who has died since he was told to attack is not told', async (t) => {
  const h = await town(t); const a = await h.join('Watcher'), b = await h.join('Friend');
  await h.dies();
  h.say(a, 'combat', { on: true, target: 'player' }, HUNTER); await settle(200);
  a.c.sendCellChange('40,40', 40 * 8192 + 100, 40 * 8192 + 100, 0); await settle(200);
  const { peer, epoch } = await h.next(); await h.pass();
  peer.sendEvent('ActorDeath', { cellKey: CELL, epoch, ref: R(HUNTER) as never, deathNo: 1, killedRecordId: 'skaal_hunter', killerPlayerId: b.id });
  await settle(300);
  a.c.sendCellChange(CELL, 4096, 4096, 0); await settle(200);
  await h.pass(); await h.pass();
  assert.deepEqual(h.heard(peer, 'combat'), []);
});

for (const how of ['talk', 'crime'] as const) test(`finding 2140: a fight begun while no simulator is up (${how}) is begun by the next one, once`, async (t) => {
  const h = await town(t); const a = await h.join('Watcher');
  const { WorldState } = await import('../src/core/worldstate');
  const was = WorldState.FIGHT_AWAIT_MS; WorldState.FIGHT_AWAIT_MS = 50; t.after(() => { WorldState.FIGHT_AWAIT_MS = was; });
  h.server.world.talkingTo = () => true;
  await h.dies();
  const claim = { cellKey: CELL, epoch: 0, ref: R(FARGOTH), combat: a.id, ...(how === 'crime' ? { crime: true } : {}) };
  a.c.sendEvent('ActorAI', claim as never);
  a.c.sendEvent('ActorAI', claim as never);
  await settle(300);
  const { peer } = await h.next();
  const told = () => evs(peer, 'ActorAI').filter((e) => e['combat'] === a.id).length;
  await peer.waitUntil(() => told() > 0, 'the next simulator hears of the fight', 6000);
  await settle(300);
  assert.equal(told(), 1);
});

test('finding 2140: a witness whose crime was paid for before the next simulator came does not attack', async (t) => {
  const h = await town(t); const a = await h.join('Watcher');
  const { WorldState } = await import('../src/core/worldstate');
  const was = WorldState.FIGHT_AWAIT_MS; WorldState.FIGHT_AWAIT_MS = 50; t.after(() => { WorldState.FIGHT_AWAIT_MS = was; });
  const me = h.server.roster.get(a.id)!;
  await h.dies();
  me.bounty = 40;
  a.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(FARGOTH), combat: a.id, crime: true } as never);
  await settle(300);
  me.bounty = 0;
  const { peer } = await h.next();
  await settle(1500);
  assert.equal(evs(peer, 'ActorAI').filter((e) => e['combat'] === a.id).length, 0);
});

for (const again of [false, true]) test(`finding 2140: a fight begun in talk and stopped before the next simulator came is ${again ? 'on when it was begun once more' : 'not begun by it'}`, async (t) => {
  const h = await town(t); const a = await h.join('Watcher');
  const { WorldState } = await import('../src/core/worldstate');
  const was = WorldState.FIGHT_AWAIT_MS; WorldState.FIGHT_AWAIT_MS = 50; t.after(() => { WorldState.FIGHT_AWAIT_MS = was; });
  h.server.world.talkingTo = () => true;
  await h.dies();
  const attack = (): void => { a.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(FARGOTH), combat: a.id } as never); };
  attack();
  await settle(150);
  a.c.sendEvent('ScriptEffect', { ref: R(FARGOTH), cellKey: CELL, kind: 'combat', args: { on: false, order: true }, script: '@dialogue:fargoth' } as never);
  await settle(150);
  if (again) { attack(); await settle(150); }
  const { peer } = await h.next();
  const told = (): number => evs(peer, 'ActorAI').filter((e) => e['combat'] === a.id).length;
  if (again) await peer.waitUntil(() => told() > 0, 'the next simulator hears of the fight', 6000);
  await settle(1500);
  assert.equal(told(), again ? 1 : 0);
  await h.pass();
  if (again) assert.equal(h.heard(peer, 'combat').length, 0, 'the "stop" of before is out of date');
});

test('finding 2001, from the review: with more said than is kept, a walk and a fight are not what is forgotten', async () => {
  const { Unheard } = await import('../src/core/unheard');
  const u = new Unheard(), say = (kind: string, args: Body, n: number) => u.add('char-a', { kind, cellKey: CELL, ref: { kind: 'ref', key: `c:${n}:0`, index: n, contentFile: 0 }, args, script: 's' } as never);
  say('ai', LEG, 1);
  say('combat', { on: true, target: 'player' }, 2);
  for (let i = 0; i < Unheard.MAX_PER_CHAR; i++) say('spell', { op: 'add', spell: `spell_${i}` }, 100 + i);
  const got = u.take('char-a', () => true);
  assert.equal(got.length, Unheard.MAX_PER_CHAR);
  assert.deepEqual(got.slice(0, 2).map((o) => o.kind), ['ai', 'combat']);
  for (let i = 0; i <= Unheard.MAX_PER_CHAR; i++) say('ai', { ...LEG, x: i }, 100 + i);
  const walks = u.take('char-a', () => true);
  assert.deepEqual([walks.length, walks[0]!.ref.key], [Unheard.MAX_PER_CHAR, 'c:101:0'], 'of walks alone, the oldest');
});
