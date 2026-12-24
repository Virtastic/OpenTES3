// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2467: TWO FRIENDS' PAGES SEND ONE PERSON ON, AND THE SECOND REPORT FOUND THEM GONE. Korst Wind-Eye goes from his hut to Lake
// Fjalding (BM_Draugr 20) and from there into the village (BM_SkaalAttack 30). Both pages run the script; the second report was filed as if the lake
// were his home. Which of the two facts a page was told went by their order in memory, and a fresh page looked for him at the lake: he stood nowhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as VILLAGE, type Friend, type GroupWorld, type Body } from './partygroup';
import { arrivalsOf, refileMoves } from '../src/phase/relocate';
import { layer, put as lay } from '../src/phase/layers';
import type { CellFacts, Fact } from '../src/phase/facts';

const HUT = 'the hut', LAKE = '0,-2', K = 'c:50:1';
type Spot = readonly [number, number, number];
const SHORE: Spot = [500, -12000, 90], SQUARE: Spot = [4000, 4000, 20];
const move = (a: Spot, cell?: string) => ({ op: 'move', cmd: cell ? 'positioncell' : 'position', args: [...a.map(String), '0', ...(cell ? [cell] : [])], source: 'script:s', site: 'script:s:1', target: 'korst wind-eye' });
const REFS = { [HUT]: { 'c:50:0': { id: 'korst wind-eye', ops: ['move'], stages: ['draugr:20', 'attack:30'] } }, [LAKE]: { 'c:50:0': { id: 'korst wind-eye', ops: ['move'], stages: ['draugr:20'], home: HUT } } };
const TABLES = {
  'phase-ref-effects.json': { stages: { 'draugr:20': [move(SHORE, LAKE)], 'attack:30': [move(SQUARE)] }, unattributed: [], writers: {} },
  'phase-quests.json': { draugr: { name: 'd', kind: 'misc', stages: [10, 20] }, attack: { name: 'a', kind: 'misc', stages: [25, 30] } },
};
const world = (t: Parameters<typeof groupWorld>[0], again?: string): Promise<GroupWorld> => groupWorld(t, {}, REFS, TABLES, again);
/** Every fact of his, whatever cell it is filed under. */
const facts = (w: GroupWorld, f: Friend): Record<string, Fact> => Object.fromEntries(Object.entries(w.server.playerStore.getCached(f.charId)?.facts ?? {}).flatMap(([c, v]) => (v[K] ? [[c, v[K]]] : [])));
const at = (cell: string, p: Spot): Fact => ({ t: 'moved', cell, pos: [...p], rot: [0, 0, 0] });
let marks = 0;
/** Until the server has read everything this friend sent so far, however loaded the machine is. */
const read = async (w: GroupWorld, f: Friend) => {
  const questId = `mark_${++marks}`;
  f.c.sendEvent('JournalEntry', { questId, index: 1 });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[questId] === 1, `${f.name} was read`);
};
const journal = async (w: GroupWorld, f: Friend, questId: string, index: number) => { f.c.sendEvent('JournalEntry', { questId, index }); await read(w, f); };
const sends = async (w: GroupWorld, f: Friend, from: string, p: Spot, to: string) => {
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: from, kind: 'move', args: { x: p[0], y: p[1], z: p[2], rotZ: 0, destCellKey: to }, script: 's' });
  await read(w, f);
};
const shownFrom = (f: Friend): unknown => ((eventsOf(f.c, 'WorldCellState').filter((b) => b['cellKey'] === VILLAGE).at(-1)?.['foreign'] as Record<string, Body> | undefined)?.[K])?.['from'];
/** Both on the quest, both reporting; he is in the village. */
const played = async (w: GroupWorld, a: Friend, b: Friend, second = true, on = true) => {
  w.party(a, b);
  for (const f of [a, b]) await journal(w, f, 'draugr', 20);
  await sends(w, a, HUT, SHORE, LAKE);
  if (second) await sends(w, b, HUT, SHORE, LAKE);
  assert.deepEqual(facts(w, b), { [HUT]: at(LAKE, SHORE) }, 'at the lake for the friend too');
  for (const f of [a, b]) await journal(w, f, 'attack', 30);
  if (on) await sends(w, a, LAKE, SQUARE, VILLAGE);
};

test('finding 2467: the second friend says it too, one move is one fact, and nothing else changes', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc'), s = await w.join('Stranger');
  await played(w, a, b);
  await settle(1500);
  const key = w.server.world.playerPhaseKey?.(a.charId, VILLAGE);
  w.peer.inbox.events.length = 0; a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
  await sends(w, b, LAKE, SQUARE, VILLAGE);
  for (const f of [a, b]) assert.deepEqual(facts(w, f), { [HUT]: at(VILLAGE, SQUARE) }, `${f.name}: from his hut, once`);
  assert.equal(w.server.world.playerPhaseKey?.(a.charId, VILLAGE), key, 'the same phase');
  // The same fact written again: the simulator hears the avatars' keys once more, as with any repeated line, and they are the ones it has.
  assert.deepEqual(w.peer.inbox.events.filter((e) => /WorldCellState|Variant/.test(e.name)).map((e) => e.name), [], 'no copy goes or comes');
  for (const e of w.peer.inbox.events.filter((x) => x.name === 'AvatarPhase').map((x) => x.value as Body)) assert.equal(e['phase'], e['id'] === s.id ? 'base' : key);
  assert.deepEqual([a, b].flatMap((f) => f.c.inbox.events.filter((e) => /ObjectRelocate|WorldCellState|CellSnapshotReplace/.test(e.name)).map((e) => e.name)), [], 'nor is a page');
  assert.deepEqual(facts(w, s), {}, 'a stranger has nothing of it');
});

test('finding 2467: a late report from the lake that names no other cell does not fetch him back', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await played(w, a, b);
  b.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: LAKE, kind: 'move', args: { x: SHORE[0], y: SHORE[1], z: SHORE[2], rotZ: 0 }, script: 's' });
  await sends(w, b, LAKE, SHORE, LAKE);
  for (const f of [a, b]) assert.deepEqual(facts(w, f)[HUT], at(VILLAGE, SQUARE), `${f.name}: still in the village`);
});

test('finding 2467: after a login each friend is told that he comes from his hut', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await played(w, a, b);
  await sends(w, b, LAKE, SQUARE, VILLAGE);
  b.c.close(); await settle(700);
  const again = await w.join('Brannoc', true);
  await until(() => shownFrom(again) === HUT, 'he is shown from his hut');
  assert.deepEqual(facts(w, again), { [HUT]: at(VILLAGE, SQUARE) });
});

test('finding 2467: real second moves go on as before: by one page, and home again by two', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await played(w, a, b, false);
  for (const f of [a, b]) assert.deepEqual(facts(w, f), { [HUT]: at(VILLAGE, SQUARE) }, 'one page alone');
  const bed: Spot = [10, 20, 30];
  await sends(w, a, VILLAGE, SHORE, LAKE);
  assert.deepEqual(facts(w, a), { [HUT]: at(LAKE, SHORE) }, 'back at the lake');
  for (const f of [a, b]) await sends(w, f, LAKE, bed, HUT);
  for (const f of [a, b]) assert.deepEqual(Object.keys(facts(w, f)), [HUT], `${f.name}: nothing under the lake`);
  const f = facts(w, a)[HUT] as Extract<Fact, { t: 'moved' }>;
  assert.deepEqual([f.t, f.cell, f.pos], ['moved', HUT, [...bed]], 'at home, where the script put him');
});

test('finding 2467: the simulator reports the script for each of them: one fact under his home', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc'), s = await w.join('Stranger'), [x, y, z] = SQUARE;
  await played(w, a, b, true, false);
  for (const f of [a, b]) w.peer.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: LAKE, kind: 'move', args: { x, y, z, rotZ: 0, destCellKey: VILLAGE }, script: 's', by: f.id });
  // An effect the simulator reports last on the same connection: both of the above are read by then.
  w.peer.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: LAKE, kind: 'move', args: { x: x + 1, y, z, rotZ: 0, destCellKey: VILLAGE }, script: 's', by: b.id });
  await until(() => (facts(w, b)[HUT] as { pos?: number[] } | undefined)?.pos?.[0] === x + 1, 'the simulator was read');
  for (const f of [a, b]) assert.deepEqual(Object.keys(facts(w, f)), [HUT], f.name);
  assert.deepEqual(facts(w, s), {}, 'a stranger has nothing of it');
});

test('finding 2467: a walk out of the lake cell, ordered when he has gone on already, is filed under his home', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES), a = await w.join('Avis'), b = await w.join('Brannoc');
  await played(w, a, b);
  await w.walk(b, LAKE);
  w.peer.sendCellChange(LAKE, 4096, -12288, 0); // an order is for somebody in reach, in a cell the simulator holds
  await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === LAKE);
  b.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: LAKE, kind: 'ai', args: { package: 'travel', x: SQUARE[0] + 1, y: SQUARE[1], z: SQUARE[2], order: true }, script: 's' });
  await until(() => Object.values(facts(w, b)).some((f) => (f as { pos?: number[] }).pos?.[0] === SQUARE[0] + 1), 'the order was read');
  assert.deepEqual(Object.keys(facts(w, b)), [HUT]);
});

test('finding 2467: a character who carries the wrong fact is healed at the login: his home keeps the end of the way, whoever wrote it', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  const store = w.server.playerStore;
  const file = (f: Friend, own: Record<string, CellFacts>) => { store.update(f.charId, (d) => { d.facts = own; d.appearance = { name: f.name } as never; }, 'now'); };
  file(a, { [HUT]: { [K]: at(VILLAGE, SQUARE) }, [LAKE]: { [K]: at(VILLAGE, SHORE), 'c:77:1': { t: 'disabled' } } });
  file(b, { [LAKE]: { [K]: at(VILLAGE, SQUARE) } });
  file(c, { [LAKE]: { [K]: at(VILLAGE, SQUARE) }, [HUT]: { [K]: at(LAKE, SHORE) } }); // as the version of 9 December wrote it, for one player alone too
  await w.stop();
  const r = await world(t, w.dataDir), a2 = await r.join('Avis', true), b2 = await r.join('Brannoc', true), c2 = await r.join('Cyra', true);
  assert.deepEqual(facts(r, a2), { [HUT]: at(VILLAGE, SQUARE) }, 'the village: what was reported where he stood is filed at his home, the other came a step behind');
  assert.deepEqual(r.server.playerStore.getCached(a2.charId)?.facts?.[LAKE], { 'c:77:1': { t: 'disabled' } }, 'others in that cell are left alone');
  assert.deepEqual(facts(r, b2), { [HUT]: at(VILLAGE, SQUARE) }, 'the only one he has goes home');
  assert.deepEqual(facts(r, c2), { [HUT]: at(VILLAGE, SQUARE) }, 'he went on from the lake: not back to it');
  for (const f of [a2, b2, c2]) await until(() => shownFrom(f) === HUT, `${f.name}: shown from his hut`);
  await r.stop();
  const z = await world(t, w.dataDir), b3 = await z.join('Brannoc', true);
  assert.deepEqual(facts(z, b3), { [HUT]: at(VILLAGE, SQUARE) }, 'and is on disk');
});

test('finding 2467: a walk or a fight still marked at his home, and a restart: the first login leaves him where he was, the next one heals', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc'), store = w.server.playerStore;
  const marks: [Friend, Fact][] = [[a, { ...at(LAKE, SHORE), id: 'e9' } as Fact], [b, { t: 'forked', id: 'f9' }]];
  for (const [f, mark] of marks) store.update(f.charId, (d) => { d.facts = { [HUT]: { [K]: mark }, [LAKE]: { [K]: at(VILLAGE, SQUARE) } }; d.appearance = { name: f.name } as never; }, 'now');
  await w.stop();
  const r = await world(t, w.dataDir);
  for (const [f] of marks) {
    const one = await r.join(f.name, true);
    await until(() => { const h = facts(r, one)[HUT]; return h === undefined || (h.t === 'moved' && h.id === undefined); }, 'the mark is gone');
    const left = Object.values(facts(r, one)).filter((x) => x.t === 'moved' && x.cell === VILLAGE);
    assert.equal(left.length, 1, `${f.name}: the village is still on record`);
    one.c.close(); await settle(600);
    const two = await r.join(f.name, true);
    await until(() => shownFrom(two) === HUT, `${f.name}: shown from his hut`);
    assert.deepEqual(facts(r, two), { [HUT]: at(VILLAGE, SQUARE) }, `${f.name}: healed at the next login`);
  }
});

test('finding 2467, pure: what the healing leaves alone, and that the order in memory decides nothing', () => {
  const homeOf = (c: string, r: string) => (r === K && (c === LAKE || c === '5,5') ? HUT : undefined);
  const heal = (f: Record<string, CellFacts>): Record<string, CellFacts> => { refileMoves(f, homeOf); return f; };
  const wrong: [string, CellFacts] = [LAKE, { [K]: at(VILLAGE, SQUARE) }];
  for (const home of [at(VILLAGE, SHORE), { t: 'dead' }] as Fact[]) {
    for (const o of [[[HUT, { [K]: home }], wrong], [wrong, [HUT, { [K]: home }]]] as [string, CellFacts][][]) {
      assert.deepEqual(heal(structuredClone(Object.fromEntries(o))), { [HUT]: { [K]: home } }, `${home.t} at home stays`);
    }
  }
  const walk = { [LAKE]: { [K]: { ...at(VILLAGE, SQUARE), id: 'e1' } as Fact } }, dead = { [LAKE]: { [K]: { t: 'dead' } as Fact } }, pose = { [LAKE]: { [K]: at(LAKE, SHORE) } }, elsewhere = { '7,7': { [K]: at(VILLAGE, SQUARE) } };
  for (const f of [walk, dead, pose, elsewhere]) assert.deepEqual(heal(structuredClone(f)), f, 'a walk, a death, a pose within the cell, a cell the tables do not know');
  const both = heal({ [HUT]: { [K]: at(VILLAGE, SQUARE) }, [LAKE]: { [K]: { t: 'dead', under: at(VILLAGE, SHORE) } as Fact } });
  assert.deepEqual(both[HUT], { [K]: at(VILLAGE, SQUARE) });
  assert.equal(both[LAKE]?.[K]?.t, 'dead', 'the body stays where it is recorded');
  const gift = { t: 'invDelta', items: { ring: 1 } } as Fact;
  const put = heal({ [HUT]: { [K]: gift }, ...Object.fromEntries([structuredClone(wrong)]) });
  assert.deepEqual([...arrivalsOf(put).get(VILLAGE)!].map((x) => [x.from, x.items]), [[HUT, { ring: 1 }]], 'what a quest gave him goes with him');
  for (const beside of [{ t: 'enabled' }, { t: 'lock', level: 0 }] as Fact[]) { // what else his home says of him stays beside the move
    const f = heal({ [HUT]: { [K]: lay(beside, at(LAKE, SHORE)) }, ...Object.fromEntries([structuredClone(wrong)]) });
    assert.deepEqual(Object.keys(f), [HUT]);
    assert.deepEqual(layer(f[HUT]![K], 'moved') && { ...layer(f[HUT]![K], 'moved'), under: undefined }, { ...at(VILLAGE, SQUARE), under: undefined }, beside.t);
    assert.deepEqual(layer(f[HUT]![K], beside.t) && { ...layer(f[HUT]![K], beside.t), under: undefined }, { ...beside, under: undefined }, beside.t);
  }
  // Lake, then 5,5, then the village, all of it misfiled: the last leg, whichever is read first.
  const legs: [string, CellFacts][] = [[LAKE, { [K]: at('5,5', SHORE) }], ['5,5', { [K]: at(VILLAGE, SQUARE) }]];
  for (const o of [legs, [...legs].reverse()]) assert.deepEqual(heal(structuredClone(Object.fromEntries(o))), { [HUT]: { [K]: at(VILLAGE, SQUARE) } });
  // The same with the first leg at home, a way that goes in a circle, and a walk still under way at home.
  const way: [string, CellFacts][] = [[HUT, { [K]: at(LAKE, SHORE) }], ...legs];
  for (const o of [way, [...way].reverse()]) assert.deepEqual(heal(structuredClone(Object.fromEntries(o))), { [HUT]: { [K]: at(VILLAGE, SQUARE) } });
  assert.equal(Object.keys(heal({ [LAKE]: { [K]: at('5,5', SHORE) }, '5,5': { [K]: at(LAKE, SHORE) } })).join(), HUT);
  const underWay = { ...at(LAKE, SHORE), id: 'e2' } as Fact;
  for (const home of [underWay, { t: 'forked', id: 'f9' }, { t: 'disabled' }, at('9,9', SHORE)] as Fact[]) { // a walk, a fight, hidden, a way that does not hang together: as it was
    assert.deepEqual(heal({ [HUT]: { [K]: home }, ...Object.fromEntries([structuredClone(wrong)]) }), { [HUT]: { [K]: home }, [LAKE]: { [K]: at(VILLAGE, SQUARE) } });
  }
  assert.deepEqual(refileMoves(undefined, homeOf), []);
});
