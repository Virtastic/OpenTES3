// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2580 (OT3-3493): THE SEVENTEENTH IN THE ROOM. Sixteen private fights run in the cell, and a quest sets somebody on one
// player more: there is no place for his copy. The script says it once. The order is owed until a place comes free. A real server, the
// peer scripted.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { MAX_VARIANTS_PER_CELL } from '../src/phase/variants';
import { CalledOutFights } from '../src/core/calledout';

const X = 'c:50:1', FAR = '6,6', SCRIPT = 'karrodmovement', PASS = 2300;
const REFS = { [CELL]: { 'c:50:0': { id: 'karrod', stages: ['tr_champion'], ops: ['startcombat'] }, 'c:51:0': { id: 'robot', stages: ['tr_champion'], ops: ['startcombat'] } } };
const TABLES = { 'script-classes.json': { [SCRIPT]: { run: 'client', why: ['reads-player'], attachedTo: [], analysis: { journalRead: ['tr_champion'], refWrites: ['startcombat'] } } } };
const orders = (w: GroupWorld) => eventsOf(w.peer, 'ScriptOrder').filter((e) => e['kind'] === 'combat').map((e) => e['by']);
const stage = (w: GroupWorld, f: Friend, n: number) => w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['tr_champion'] = n; });
const kept = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.calledOut?.[X];
const foeOf = (w: GroupWorld, f: Friend) => (Object.values(eventsOf(w.peer, 'QuestFoes').at(-1)?.['foes'] ?? {}) as { id: number }[]).some((r) => r.id === f.id);
const setOn = (w: GroupWorld, f: Friend): void => {
  stage(w, f, 70);
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind: 'combat', args: { on: true, target: 'player', order: true }, script: SCRIPT });
};
/** Every place taken: each of the sixteen fights somebody else there. */
async function full(t: TestContext): Promise<{ w: GroupWorld; crowd: Friend[] }> {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES), crowd: Friend[] = [];
  for (let i = 0; i < MAX_VARIANTS_PER_CELL; i++) {
    const f = await w.join(`Stranger${String.fromCharCode(97 + i)}`);
    w.blow(f, 51, 'robot');
    await until(() => w.server.forks.size === i + 1, `the fight of ${f.name}`);
    crowd.push(f);
  }
  return { w, crowd };
}

test('finding 2580: no place for his copy: he goes for them as soon as one of the others is done, once, and a blow of theirs meanwhile is no assault', async (t) => {
  const { w, crowd } = await full(t);
  const a = await w.join('Avis');
  setOn(w, a);
  await until(() => kept(w, a) !== undefined, 'written down');
  await until(() => foeOf(w, a), 'the simulator knows whom the quest has set on them');
  await settle(2 * PASS);
  assert.deepEqual(orders(w), [], 'nobody has made room');
  assert.equal(w.server.forks.size, MAX_VARIANTS_PER_CELL);
  await w.walk(crowd[3]!, FAR);
  await until(() => orders(w).length === 1, 'he is told now');
  assert.deepEqual(orders(w), [a.id]);
  assert.notEqual(w.server.world.variants.get(CELL, X, w.server.phases.keyOf(a.charId, CELL) ?? ''), undefined, 'a copy of their own');
  await settle(3 * PASS);
  assert.equal(orders(w).length, 1, 'once');
});

test('finding 2580: two wait and one place comes free: whoever has waited longest gets it, and the other the next one', async (t) => {
  const { w, crowd } = await full(t);
  const late = await w.join('Zara'), first = await w.join('Avis'); // Zara is the earlier one in the roster
  setOn(w, first);
  await until(() => kept(w, first) !== undefined, 'the first waits');
  setOn(w, late);
  await until(() => kept(w, late) !== undefined, 'the second waits');
  await w.walk(crowd[0]!, FAR);
  await until(() => orders(w).length === 1, 'one place');
  await settle(2 * PASS);
  assert.deepEqual(orders(w), [first.id]);
  await w.walk(crowd[1]!, FAR);
  await until(() => orders(w).length === 2, 'the next place');
  assert.deepEqual(orders(w), [first.id, late.id]);
});

test('finding 2580: the quest has gone on while they waited: he leaves them alone', async (t) => {
  const { w, crowd } = await full(t);
  const a = await w.join('Avis');
  setOn(w, a);
  await until(() => kept(w, a) !== undefined, 'written down');
  await settle(PASS); // the pass after the order takes the stages again
  stage(w, a, 80);
  await w.walk(crowd[0]!, FAR);
  await until(() => kept(w, a) === undefined, 'forgotten');
  await settle(2 * PASS);
  assert.deepEqual(orders(w), []);
});

const PEOPLE = Number(process.env.ROOM_PEOPLE ?? 24);
test(`findings 2580 and 2340: ${PEOPLE} people in one room, the same quest sets the same man on all of them in the same second: everybody has their fight`, { timeout: 280_000 }, async (t) => {
  const rules = JSON.parse(process.env.ROOM_RULES ?? '{}') as Record<string, unknown>;
  const w = await groupWorld(t, { sharing: { scriptClasses: true }, rules, server: { password: 'peer-secret-1', maxPlayers: 200 }, limits: { harness: true, maxConnsPerIp: 200, loginPerMinPerIp: 1000 } }, REFS, TABLES);
  const all: Friend[] = [];
  for (let i = 0; i < PEOPLE; i++) all.push(await w.join(`Guest${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))}`));
  for (let i = 0; i + 1 < PEOPLE; i += 8) w.party(all[i]!, all[i + 1]!); // two of every eight are friends
  await settle(500);
  const dead = (f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t === 'dead', began = Date.now(), took = new Map<string, number>(), dying = new Set<string>();
  let most = 0;
  const pass = setInterval(() => { // each fight ends after one to three seconds
    most = Math.max(most, w.server.world.variants.inCell(CELL).length);
    for (const f of all) { w.awake(f); if (dead(f) && !took.has(f.charId)) took.set(f.charId, Date.now() - began); }
    for (const f of w.server.forks.all()) {
      const who = all.find((x) => f.members.includes(x.charId));
      if (!who || dying.has(f.id)) continue;
      dying.add(f.id);
      setTimeout(() => w.copyDies(w.server.forks.all().find((x) => x.id === f.id)?.phase ?? f.phase, 50, who, 'karrod'), 1000 + (dying.size % 5) * 500);
    }
  }, 100);
  t.after(() => clearInterval(pass));
  for (const f of all) setOn(w, f);
  await until(() => all.every((f) => took.has(f.charId)), 'everybody has fought him', 240_000).catch((e: Error) => { throw new Error(`${e.message}; ${all.length - took.size} never did`); });
  const ms = [...took.values()].sort((x, y) => x - y);
  console.log(`FOES ${PEOPLE} people: half were done after ${Math.round(ms[ms.length >> 1]! / 1000)} s, the last after ${Math.round(ms.at(-1)! / 1000)} s; private copies at most ${most}`);
  assert.ok(most <= MAX_VARIANTS_PER_CELL);
  await until(() => !all.some((f) => foeOf(w, f)), 'nobody is owed anything any more');
});

test('finding 2580: whoever is refused every time does not take every turn: the next one in the row has theirs', async () => {
  const quest = { cell: CELL, script: 'called', stages: {} };
  const docs: Record<string, unknown> = { a: { calledOut: { [X]: quest } }, b: { calledOut: { [X]: quest } } };
  const people = ['a', 'b'].map((charId, i) => ({ id: i + 1, charId, name: charId, cellKey: CELL }));
  const asked: string[] = [];
  const fights: CalledOutFights = new CalledOutFights({
    online: () => people, doc: (c: string) => docs[c], update: (c: string, fn: (d: unknown) => void) => fn(docs[c]), reads: () => undefined, answersBlow: () => false,
    dead: () => false, foeRef: () => undefined, fallen: () => false, body: () => undefined, gone: () => false, elsewhere: () => false, lies: () => false, fighting: () => {},
    at: () => undefined, holder: () => 1, room: () => 1,
    order: async (p: { charId: string }) => { asked.push(p.charId); fights.waits(p as never, X); return 'refused'; },
  } as never);
  const pass = async (): Promise<string> => { asked.length = 0; fights.sweep(); await settle(5); return asked.join(''); };
  await pass(); // they have only just come
  assert.equal(await pass(), 'ab', 'asked for both, and there is no place');
  assert.equal(`${await pass()}${await pass()}${await pass()}`, 'aba', 'one place a pass: turn about');
});
