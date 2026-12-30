// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2557 (OT3-3479): THE PARTY PARTED, AND WHOEVER THE QUEST HAD SET DOWN STOOD CALM. Karrod, Hroldar, Seler, Heart-Fang: a
// quest sets them down or switches them on, so the quest's fight is no private one (finding 2554) but goes on in the one body everybody at
// that stage sees. When the party parts, one of them sees another body, new and calm. A real server, the peer scripted.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '6,6', SCRIPT = 'karrodmovement', PASS = 2300; // a little more than the server's pass
const REFS = { [CELL]: { 'c:50:0': { id: 'karrod', stages: ['tr_champion'], ops: ['startcombat', 'enable', 'disable'] } } };
const TABLES = { 'script-classes.json': { [SCRIPT]: { run: 'client', why: ['reads-player'], attachedTo: [], analysis: { journalRead: ['tr_champion'], refWrites: ['startcombat'] } } } };
const world = async (t: TestContext): Promise<GroupWorld> => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES);
  w.server.world.peerHolds = () => true; // the test's simulator sends no anchors
  return w;
};
const orders = (w: GroupWorld) => eventsOf(w.peer, 'ScriptOrder').filter((e) => e['kind'] === 'combat' && (e['args'] as { on?: boolean }).on === true);
const tag = (w: GroupWorld, f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL)!;
const copy = (w: GroupWorld, f: Friend) => w.server.world.variants.get(CELL, X, tag(w, f));
const setOn = (w: GroupWorld, f: Friend): void => {
  w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['tr_champion'] = 70; });
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind: 'combat', args: { on: true, target: 'player', order: true }, script: SCRIPT });
};
/** The simulator says whom the copy in `vphase` (the shared body: none) fights. */
const fights = async (w: GroupWorld, foe: Friend | false, vphase?: string): Promise<void> => {
  w.peer.sendEvent('ActorAI', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, ...(vphase ? { vphase } : {}), combat: foe ? foe.id : false });
  await settle(PASS); // a pass sees it
};
/** Avis leads, Cyra's stories differ from theirs, and both their quests have set him down in the same place; Cyra's sets him on her. */
async function duel(t: TestContext): Promise<{ w: GroupWorld; a: Friend; c: Friend; phase: string }> {
  const w = await world(t);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  for (const f of [a, c]) assert.equal(w.server.phaseFacts.set(f.charId, CELL, X, { t: 'moved', cell: CELL, pos: [2000, 2000, 10], rot: [0, 0, 0], here: true }), true);
  assert.equal(w.server.phaseFacts.set(c.charId, CELL, 'c:90:1', { t: 'dead' }), true);
  w.party(a, c);
  await until(() => tag(w, a) === tag(w, c) && copy(w, c)?.kind === 'rest', 'one body for the two of them');
  setOn(w, c);
  await until(() => orders(w).length === 1, 'the fight');
  assert.equal(w.server.forks.size, 0, 'no private one');
  return { w, a, c, phase: tag(w, c) };
}

test('finding 2557: kicked while he goes for the leader: their own one is told to fight them, once', async (t) => {
  const { w, a, c, phase } = await duel(t);
  await fights(w, a, phase); // his last blow was at the leader
  assert.equal(w.server.social.partyKick(a.me, c.me.accountKey), 'ok');
  await until(() => tag(w, c) !== phase && copy(w, c) !== undefined, 'another body in their own world');
  await until(() => orders(w).length === 2, 'he is told again');
  assert.deepEqual([orders(w)[1]!['by'], orders(w)[1]!['vphase']], [c.id, tag(w, c)]);
  await settle(3 * PASS);
  assert.equal(orders(w).length, 2, 'once, and not for the leader, on whom no quest set him');
});

test('finding 2557: kicked while he goes for them: he comes along (finding 765) and fights on without a word', async (t) => {
  const { w, a, c, phase } = await duel(t);
  await fights(w, c, phase);
  const body = copy(w, c);
  assert.equal(w.server.social.partyKick(a.me, c.me.accountKey), 'ok');
  await until(() => tag(w, c) !== phase, 'their own world');
  await settle(3 * PASS);
  assert.equal(copy(w, c), body, 'the same one');
  assert.equal(orders(w).length, 1);
});

test('finding 2557: a spell had calmed him before the party parted: he stays calm', async (t) => {
  const { w, a, c, phase } = await duel(t);
  await fights(w, a, phase);
  await fights(w, false, phase);
  assert.equal(w.server.social.partyKick(a.me, c.me.accountKey), 'ok');
  await until(() => tag(w, c) !== phase && copy(w, c) !== undefined, 'another body in their own world');
  await settle(4 * PASS);
  assert.equal(orders(w).length, 1);
  const alone = copy(w, c);
  (w.server.social as unknown as { spamSent: Map<string, number[]> }).spamSent.clear(); // one invitation in half a minute: not what is asked here
  w.party(a, c); // and together again: another change of body, and nobody has said a word about the one in between
  await until(() => tag(w, c) === tag(w, a) && copy(w, c) !== alone, 'the leader\'s body again');
  await settle(4 * PASS);
  assert.equal(orders(w).length, 1, 'nor does the second change set him on them');
});

test('finding 2556: while the simulator is still making the copy they will see, their quest has set him on them all the same', async (t) => {
  const { w, c } = await duel(t);
  const told = () => Object.values(eventsOf(w.peer, 'QuestFoes').at(-1)?.['foes'] ?? {}) as { id: number }[];
  await until(() => told().some((r) => r.id === c.id), 'the simulator knows');
  const body = w.server.world.bodyFor.bind(w.server.world);
  let asked = 0;
  w.server.world.bodyFor = (p, cell, key) => { if (p.id !== c.id || key !== X) return body(p, cell, key); asked += 1; return undefined; };
  await settle(2 * PASS);
  assert.ok(asked > 0, 'a pass has found no body');
  assert.equal(told().some((r) => r.id === c.id), true, 'a blow in these seconds is no assault');
});

test('finding 2557: switched on by their quest only: the leader walks in, nobody stands there; once the leader has left he fights them again', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  (doc.enabled ??= {})[X] = false; // as the game has him
  assert.equal(w.server.phaseFacts.set(c.charId, CELL, X, { t: 'enabled' }), true);
  await w.walk(a, FAR);
  w.party(a, c);
  await until(() => w.server.world.refPresentFor(c.me, CELL, X) && !w.server.world.refPresentFor(a.me, CELL, X), 'he stands there for one of them');
  setOn(w, c);
  await until(() => orders(w).length === 1, 'the fight');
  await fights(w, c);
  assert.equal(w.server.forks.size, 0, 'no private one');
  await w.walk(a, CELL);
  await until(() => tag(w, c) === tag(w, a) && w.server.world.bodyFor(c.me, CELL, X) === undefined, 'the leader\'s world has nobody there');
  await fights(w, false);
  await settle(14_000); // longer than the five tries
  assert.equal(orders(w).length, 1, 'nobody is told to fight there');
  await w.walk(a, FAR);
  await until(() => orders(w).length === 2, 'he fights them again, in their own world');
  assert.equal(orders(w)[1]!['by'], c.id);
  await settle(3 * PASS);
  assert.equal(orders(w).length, 2, 'once');
});

test('finding 2557: switched on by their quest and then set down elsewhere in the same room: the shared world has him off, and he stands there for them', async (t) => {
  const w = await world(t);
  const c = await w.join('Cyra');
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  (doc.enabled ??= {})[X] = false;
  assert.equal(w.server.phaseFacts.set(c.charId, CELL, X, { t: 'moved', cell: CELL, pos: [2000, 2000, 10], rot: [0, 0, 0], here: true, under: { t: 'enabled' } }), true);
  setOn(w, c);
  await until(() => orders(w).length === 1, 'the fight');
  // No copy of his, and the simulator says of no phase that he is in it: what they see is the shared body, set down by their quest.
  const s = w.server.world as unknown as { phaseStream: { tagged(): boolean }; variants: { get(): unknown }; comingCopy(): unknown };
  s.phaseStream.tagged = () => false; s.variants.get = () => undefined; s.comingCopy = () => undefined;
  assert.notEqual(w.server.world.bodyFor(c.me, CELL, X), undefined);
});
