// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2556 (OT3-3476): A BLOW AT A QUEST'S OPPONENT WAS AN ASSAULT WHILE HE STOOD CALM. A quest sets somebody on a player
// once; the fight is broken off (they left, fell, the party parted) and the server gives the order again some seconds later, or when
// they walk up to him. In the original he would be in the fight all the time. A real server, the peer scripted.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '6,6', SCRIPT = 'karrodmovement';
const REFS = { [CELL]: { 'c:50:0': { id: 'karrod', stages: ['tr_champion'], ops: ['startcombat'] }, 'c:51:0': { id: 'robot', stages: ['tr_champion'], ops: ['startcombat'] } } };
const TABLES = { 'script-classes.json': { [SCRIPT]: { run: 'client', why: ['reads-player'], attachedTo: [], analysis: { journalRead: ['tr_champion'], refWrites: ['startcombat'] } } } };
const world = (t: TestContext): Promise<GroupWorld> => groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES);
const copyOf = (w: GroupWorld, f: Friend): Body => w.server.world.variants.get(CELL, X, w.server.phases.keyOf(f.charId, CELL) ?? '') as unknown as Body;
const order = (f: Friend, args: Record<string, unknown>) =>
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind: 'combat', args: { ...args, order: true }, script: SCRIPT });
const stage = (w: GroupWorld, f: Friend, n: number) => w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['tr_champion'] = n; });
const kept = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.calledOut?.[X];
/** The quest sets him on them, and they get away. */
async function brokenOff(w: GroupWorld, f: Friend): Promise<void> {
  stage(w, f, 70);
  order(f, { on: true, target: 'player' });
  await until(() => kept(w, f) !== undefined && w.server.forks.size === 1, 'the duel');
  await w.walk(f, FAR);
  await until(() => w.server.forks.size === 0, 'broken off');
}
/** They strike him before the order is given again. */
async function strikes(w: GroupWorld, f: Friend): Promise<Body> {
  w.blow(f, 50, 'karrod');
  await until(() => w.server.forks.size === 1, 'the private fight', 1500);
  return copyOf(w, f);
}

test('finding 2556: they are back and strike him before he goes for them: no assault, and his death no murder', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await brokenOff(w, a);
  await w.walk(a, CELL);
  const copy = await strikes(w, a);
  assert.equal(copy['struck'], a.id);
  assert.notEqual(copy['crime'], true, 'the quest began it');
  assert.equal(copy['fought'], 'self', 'and the copy knows it for as long as it lives');
});

test('finding 2556: the quest has moved on a moment ago: he has nothing to do with them any more, and a blow is an assault', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await brokenOff(w, a);
  await settle(2300); // the pass after the order takes the stages again
  await w.walk(a, CELL);
  stage(w, a, 80);
  assert.ok(kept(w, a), 'no pass has seen it yet');
  assert.equal((await strikes(w, a))['crime'], true);
});

test('finding 2556: a friend of the party who stands beside them is excused as well, a stranger is not', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), c = await w.join('Cyra'), s = await w.join('Sura');
  await w.walk(c, FAR); await w.walk(s, FAR);
  await brokenOff(w, a);
  w.party(a, c);
  await w.walk(c, CELL);
  await w.walk(a, CELL);
  assert.equal((await strikes(w, c))['fought'], 'self', 'the friend strikes first');
  await w.walk(s, CELL);
  w.blow(s, 50, 'karrod');
  await until(() => w.server.forks.size === 2, 'the stranger\'s own fight');
  assert.equal(copyOf(w, s)['crime'], true, 'he had not been set on the stranger');
});

test('finding 2556: a friend whose quest set him on them is far away: whoever goes to him alone and strikes has begun it', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  await brokenOff(w, a);
  w.party(a, c);
  assert.equal((await strikes(w, c))['crime'], true);
});

test('finding 2556: a fight between two others (finding 1478) excuses nobody\'s blow', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  stage(w, a, 70);
  order(a, { on: true, target: 'robot' });
  await until(() => kept(w, a)?.foe === 'robot', 'one set on the other');
  w.blow(a, 50, 'karrod');
  await until(() => w.server.forks.size === 1 && copyOf(w, a)['struck'] === a.id, 'the private fight');
  assert.equal(copyOf(w, a)['crime'], true);
});

// Whoever the quest itself set down has a copy of his own and no private fight: the simulator judges that blow, and must know before it falls.
const foes = (w: GroupWorld) => Object.values(eventsOf(w.peer, 'QuestFoes').at(-1)?.['foes'] ?? {}) as { id: number; refs: unknown }[];
test('finding 2556: the simulator is told whom a quest has set on whom, and at once when it is over', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, c);
  stage(w, a, 70);
  order(a, { on: true, target: 'player' });
  await until(() => foes(w).length === 2, 'told, for the friend beside them too');
  assert.deepEqual(foes(w).map((r) => r.id).sort((x, y) => x - y), [a.id, c.id].sort((x, y) => x - y));
  for (const r of foes(w)) assert.deepEqual(Object.values(r.refs as object), [contentRef(50)]);
  await w.walk(c, FAR);
  await settle(2300); // a pass has seen it
  assert.equal(foes(w).length, 2, 'away for a moment: it is their fight still, and a blow as they come back is no assault');
  assert.equal(w.server.social.partyKick(a.me, c.me.accountKey), 'ok');
  await until(() => foes(w).length === 1, 'they are no friend of the party any more');
  assert.equal(foes(w)[0]!.id, a.id);
  const said = eventsOf(w.peer, 'QuestFoes').length;
  await settle(4300);
  assert.equal(eventsOf(w.peer, 'QuestFoes').length, said, 'only when it changes');
  order(a, { on: false, target: 'player' });
  await until(() => foes(w).length === 0, 'he yields', 1500);
});

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
test('finding 2556: the engine takes a copy for its original', { skip: existsSync(APP) ? false : 'openmw/ is not part of the server image' }, () => {
  const src = readFileSync(join(APP, 'mwmp', 'puppets.cpp'), 'utf8');
  srcMatch(src, /const ESM::RefNum original = variantOriginal\(actor\);\s*return it->second\.count\(original\.isSet\(\) \? original : actor\) != 0;/);
  srcMatch(src, /calmsOfAvatars\(\)\.erase\(ref\);[^\n]*\n\s*foesOfAvatars\(\)\.erase\(ref\);/, 'a body that is gone');
});
