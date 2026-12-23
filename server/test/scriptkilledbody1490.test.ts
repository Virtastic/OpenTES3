// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1490: THE BODY OF SOMEBODY A QUEST'S SCRIPT KILLED WHILE NOBODY WAS LOOKING. Warlord_aScript kills
// Dovor Oren two days after the talk, while the player is anywhere but in the Vacant Manor; MS_Warlords_a goes on when
// the player finds him there (WarlordOren: stage 35, OnActivate). SadriThief lays the guard in Sadri Manor and
// Tadera Andules in the sewers, where MS_Thief has the player find them, and sends Alvan Llarys out into Godsreach.
// Each became the character's `dead` fact, which only hid them: no body anywhere. On a real server, with
// a scripted sim peer. Refs and places are the retail ones (Tribunal.esm; content file 1 here, as in helpers.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { evs, K, questWorld, R, settle, type Body } from './questmpworld';

const VACANT = 'mournhold, vacant manor', SADRI = 'mournhold, sadri manor', SEWER = 'old mournhold: residential sewers';
const OUTSIDE = 'mournhold, godsreach', HALL = "mournhold, craftsmen's hall";
const DOVOR = 8866, GUARD = 22865, ALVAN = 22866, TADERA = 22867;
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

const refs = (rows: Record<string, Record<number, Body>>): Body =>
  Object.fromEntries(Object.entries(rows).map(([c, r]) => [c, Object.fromEntries(Object.entries(r).map(([i, v]) => [`c:${i}:0`, v]))]));
const TABLES = { 'phase-refs.json': refs({
  [VACANT]: { [DOVOR]: { id: 'dovor oren', ops: ['kill', 'additem', 'disable'], stages: ['ms_warlords_a:35'] } },
  [SADRI]: { [GUARD]: { id: 'ordinator_mh_sadri', ops: ['disable', 'kill', 'move', 'removeitem'], stages: ['ms_thief:30', 'ms_thief:80'] },
    [ALVAN]: { id: 'alvan llarys', ops: ['move'], stages: ['ms_thief:30'] }, [TADERA]: { id: 'tadera andules', ops: ['kill', 'move'], stages: ['ms_thief:30'] } },
  [SEWER]: { [TADERA]: { id: 'tadera andules', ops: ['move'], stages: ['ms_thief:30'], home: SADRI } },
  [OUTSIDE]: { [ALVAN]: { id: 'alvan llarys', ops: ['move'], stages: ['ms_thief:30'], home: SADRI } },
}) };
const world = (t: test.TestContext, cell: string): Promise<World> => questWorld(t, {}, { cell, tables: TABLES });

const goes = async (w: World, p: Who, cellKey: string): Promise<Body> => {
  p.c.inbox.events.length = 0;
  w.peer.sendCellChange(cellKey, 0, 0, 0);
  p.c.sendCellChange(cellKey, 0, 0, 0);
  await p.c.waitUntil(() => evs(p.c, 'WorldCellState').some((b) => b['cellKey'] === cellKey), `the state of ${cellKey}`);
  await settle();
  return evs(p.c, 'WorldCellState').filter((b) => b['cellKey'] === cellKey).at(-1)!;
};
const effect = (p: Who, cellKey: string, i: number, kind: string, args: Body = {}, script = 'sadrithief'): void =>
  p.c.sendEvent('ScriptEffect', { ref: R(i), cellKey, kind, args, script } as never);
const has = (b: Body, list: string, i: number): boolean => ((b[list] ?? []) as string[]).includes(K(i));
/** Tribunal's SadriThief, as the player's client reports it from the Craftsmen's Hall. */
const sadriThief = async (w: World, p: Who): Promise<void> => {
  effect(p, SADRI, GUARD, 'move', { x: 37.592, y: 141.316, z: -274.898, rotZ: 1.5, destCellKey: SADRI });
  effect(p, SADRI, GUARD, 'kill');
  effect(p, SADRI, GUARD, 'removeitem', { item: 'ebony scimitar', count: 1 });
  effect(p, SADRI, ALVAN, 'move', { x: 704, y: 1891, z: 250, rotZ: 4, destCellKey: OUTSIDE });
  effect(p, SADRI, TADERA, 'move', { x: -3203.457, y: 11987.781, z: 340.149, rotZ: 1.2, destCellKey: SEWER });
  effect(p, SEWER, TADERA, 'kill');
  await settle();
  assert.deepEqual([GUARD, ALVAN, TADERA].map((i) => w.fact(p, i, SADRI)?.t), ['dead', 'moved', 'dead'], 'the facts of SadriThief');
};
/** The peer answers what is on a body, when it is asked. */
const answers = async (w: World, items: Body[]): Promise<Body> => {
  const ask = (await w.peer.waitEvent('ContainerSeedAsk')).value as Body;
  w.peer.sendEvent('ContainerOpen', { ref: ask['ref'], cellKey: ask['cellKey'], corpse: ask['corpse'], contents: items } as never);
  return ask;
};
const take = async (p: Who, cellKey: string, i: number, itemId: string, opId: number): Promise<Body> => {
  p.c.sendEvent('ContainerOpRequest', { ref: R(i), cellKey, opId, op: 'take', itemId, n: 1 });
  return (await p.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId)).value as Body;
};

test('finding 1490: Dovor Oren, dead while the player was away, lies in the Vacant Manor, also after a relog; a stranger meets him alive', async (t) => {
  const w = await world(t, VACANT);
  const a = await w.join('w-a'), b = await w.join('w-b');
  await goes(w, a, HALL);
  effect(a, VACANT, DOVOR, 'kill', {}, 'warlord_ascript');
  await settle();
  assert.equal(w.fact(a, DOVOR, VACANT)?.t, 'dead');
  let s = await goes(w, a, VACANT);
  assert.ok(has(s, 'deaths', DOVOR) && !has(s, 'disabled', DOVOR), 'nobody lies in the manor: MS_Warlords_a stops at 35');
  s = await goes(w, b, VACANT);
  assert.ok(!has(s, 'deaths', DOVOR) && !has(s, 'disabled', DOVOR), 'he is dead for a stranger');
  a.c.close();
  await settle();
  const again = await w.join('w-a', true);
  s = await goes(w, again, VACANT);
  assert.ok(has(s, 'deaths', DOVOR) && !has(s, 'disabled', DOVOR), 'the body was gone after a relog');
});

test('finding 1490: SadriThief from across the town: Alvan waits outside, the guard and Tadera lie where the script laid them, for a friend in the party too', async (t) => {
  const w = await world(t, SADRI);
  const a = await w.join('s-a'), b = await w.join('s-b');
  await w.party(a, b);
  await goes(w, a, HALL);
  await sadriThief(w, a);
  for (const [who, p] of [['the player', a], ['the player after a relog', undefined]] as const) {
    let me = p;
    if (!me) { a.c.close(); await settle(); me = await w.join('s-a', true); }
    const out = await goes(w, me, OUTSIDE);
    assert.equal(((out['foreign'] as Record<string, Body>)?.[K(ALVAN)])?.['x'], 704, `${who}: Alvan is not outside`);
    w.peer.sendEvent('ResyncRequest', { cellKey: OUTSIDE });
    const row = ((await w.peer.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === OUTSIDE && (((v as Body)['variants'] ?? []) as Body[]).length > 0)).value as Body)['variants'] as Body[];
    assert.equal((row.find((r) => r['ref'] === K(ALVAN))?.['pose'] as Body)?.['x'], 704, `${who}: the peer's copy is not at the script's place`);
    const manor = await goes(w, me, SADRI);
    assert.ok(has(manor, 'deaths', GUARD) && !has(manor, 'disabled', GUARD), `${who}: no dead guard in the manor`);
    assert.equal((manor['moved'] as Record<string, Body>)[K(GUARD)]?.['x'], 37.592, `${who}: the guard lies elsewhere`);
    assert.ok(has(manor, 'disabled', TADERA) && !has(manor, 'deaths', TADERA), `${who}: Tadera is still at home`);
    assert.equal((manor['elsewhere'] as Record<string, string>)?.[K(TADERA)], SEWER, `${who}: the manor switches Tadera off where she lies`);
    const sewer = await goes(w, me, SEWER);
    assert.ok(has(sewer, 'deaths', TADERA), `${who}: no body in the sewers`);
    assert.deepEqual((sewer['foreign'] as Record<string, Body>)[K(TADERA)], { from: SADRI, x: -3203.457, y: 11987.781, z: 340.149, rotZ: 1.2 });
  }
});

test('finding 1490: a friend in the leader\'s world finds the bodies as well, a stranger none', async (t) => {
  const w = await world(t, SADRI);
  const a = await w.join('f-a'), b = await w.join('f-b'), c = await w.join('f-c');
  await w.party(a, b);
  await sadriThief(w, a);
  const friend = await goes(w, b, SEWER);
  assert.ok(has(friend, 'deaths', TADERA), 'the friend finds nobody');
  const stranger = await goes(w, c, SEWER);
  assert.ok(!has(stranger, 'deaths', TADERA) && (stranger['foreign'] as Body | undefined)?.[K(TADERA)] === undefined, 'a stranger finds her');
});

test('finding 1490: what is on such a body is taken once: the peer says what the living one carries, the quest\'s own changes are laid over it', async (t) => {
  const w = await world(t, SADRI);
  const a = await w.join('l-a');
  await sadriThief(w, a);
  for (const [cellKey, i, left] of [[SADRI, GUARD, 'indoril_boots'], [SEWER, TADERA, 'common_shoes_01']] as const) {
    await goes(w, a, cellKey);
    w.peer.inbox.events.length = 0;
    a.c.sendEvent('ContainerOpen', { ref: R(i), cellKey, contents: [{ id: 'daedric dai-katana', n: 9 }] });
    const ask = await answers(w, [{ id: left, n: 1 }, { id: 'ebony scimitar', n: 1 }]);
    assert.equal(ask['cellKey'], cellKey);
    const got = ((await a.c.waitEvent('ContainerState')).value as Body)['items'] as { id: string }[];
    assert.deepEqual(got.map((x) => x.id), i === GUARD ? [left] : [left, 'ebony scimitar'], 'the script took the guard\'s scimitar');
    assert.equal((await take(a, cellKey, i, left, i))['ok'], true, 'the take was refused');
    a.c.inbox.events.length = w.peer.inbox.events.length = 0;
    await goes(w, a, cellKey);
    a.c.sendEvent('ContainerOpen', { ref: R(i), cellKey });
    const after = ((await a.c.waitEvent('ContainerState')).value as Body)['items'] as { id: string }[];
    assert.ok(!after.some((x) => x.id === left), 'the same thing twice');
    assert.equal(evs(w.peer, 'ContainerSeedAsk').length, 0, 'the body was filled again');
  }
});

test('finding 1490: a script that clears the body away clears it, and one that kills somebody it had hidden leaves no body', async (t) => {
  const w = await world(t, SADRI);
  const a = await w.join('c-a');
  await sadriThief(w, a);
  const off = (cellKey: string, i: number): void => a.c.sendEvent('ObjectEnabled', { ref: R(i), cellKey, enabled: false, script: 'sadrifight' });
  off(SADRI, GUARD); // SadriFight, as Golena dies
  await settle();
  const manor = await goes(w, a, SADRI);
  assert.ok(!has(manor, 'deaths', GUARD) && has(manor, 'disabled', GUARD), 'the guard lies there after SadriFight took him away');
  off(VACANT, DOVOR);
  await settle();
  assert.equal(w.fact(a, DOVOR, VACANT)?.t, 'disabled');
  effect(a, VACANT, DOVOR, 'kill', {}, 'x');
  await settle();
  assert.deepEqual(w.fact(a, DOVOR, VACANT), { t: 'dead' });
  const vacant = await goes(w, a, VACANT);
  assert.ok(!has(vacant, 'deaths', DOVOR) && has(vacant, 'disabled', DOVOR), 'a hidden one is shown as a body');
});
