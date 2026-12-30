// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2373, on the real server: AN ARREST IN THE MIDDLE OF SOMETHING. Somebody wanted leads a person, has a private fight
// and is talking when the guard comes; or has a duel or a trade open; or the guard is killed while they read. A friend and a stranger
// stand beside them. What was going on stands (or ends for its own reason), and nothing of it reaches the others.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const LED = 'c:50:1', FOE = 'c:51:1', GUARD = 300, NEXT = 301, Q = 'pilgrimage', PRISON = 'Imperial Prison Ship';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`] }, 'c:51:0': { id: 'townsman', stages: [`${Q}:10`] }, 'c:52:0': { id: 'clerk' } } };
const doc = (w: GroupWorld, f: Friend): Record<string, unknown> => {
  const { lastSeen: _l, positions: _p, ...d } = JSON.parse(JSON.stringify(w.server.playerStore.getCached(f.charId))) as Record<string, unknown>;
  return d;
};
const changed = (a: Record<string, unknown>, b: Record<string, unknown>): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
const copies = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.state === 'live');
const names = (w: GroupWorld): string[] => copies(w).map((v) => `${v.refKey} ${v.follow === undefined ? 'fights' : 'walks'}`).sort();
const bounty = (w: GroupWorld, f: Friend): number => w.server.playerStore.getCached(f.charId)?.bounty ?? 0;
const wanted = async (w: GroupWorld, f: Friend, n: number): Promise<void> => {
  const to = bounty(w, f) + n;
  w.peer.sendEvent('PlayerCrime', { id: f.id, bounty: n, kind: 'assault' });
  await until(() => bounty(w, f) === to, `${f.name} is wanted`);
};
const arrest = async (w: GroupWorld, f: Friend, guard = GUARD): Promise<void> => {
  const n = eventsOf(f.c, 'PlayerArrest').length;
  w.peer.sendEvent('PlayerArrest', { id: f.id, guard: contentRef(guard) });
  await until(() => eventsOf(f.c, 'PlayerArrest').length > n, `${f.name} is arrested`);
};

for (const who of ['the leader', 'the friend']) for (const jail of [false, true]) {
  test(`2373: ${who} is arrested while leading somebody, in a fight and in a talk, and ${jail ? 'goes to jail' : 'pays'}`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), b = await w.join('Brannoc'), s = await w.join('Stranger');
    for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
    w.party(a, b);
    await settle(300);
    const out = who === 'the leader' ? a : b, stays = out === a ? b : a;
    w.server.world.onEscortOrder?.(out.me, CELL, CELL, LED);
    await settle(300);
    w.blow(out, 51);
    await settle(500);
    out.c.sendEvent('DialogueLock', { ref: contentRef(52), cellKey: CELL, want: true });
    await settle(2600);
    assert.equal(w.server.quests.holdsDialogue(out.id), true, 'in a talk');
    const had = names(w);
    assert.equal(had.length, 2, `somebody to lead and a fight: ${had.join()}`);
    await wanted(w, out, 40);
    const before = doc(w, stays), stranger = doc(w, s), mine = doc(w, out);

    // The guard is there: the page closes the talk (closeOwnedWindows) and opens his window, which takes no lock.
    await arrest(w, out);
    out.c.sendEvent('DialogueLock', { ref: contentRef(52), cellKey: CELL, want: false });
    out.c.sendEvent('UiBusy', { busy: true });
    await settle(400);
    assert.equal(w.server.quests.heldByOther('c:52:1', stays.id), false, 'the clerk is free for the others');
    stays.c.sendEvent('DialogueLock', { ref: contentRef(52), cellKey: CELL, want: true });
    await until(() => w.server.quests.holdsDialogue(stays.id), 'the friend talks to the clerk now');
    out.c.sendEvent('CrimeUpdate', { bounty: 0, base: 40, oseq: 1 });
    await until(() => bounty(w, out) === 0, 'paid');
    out.c.sendEvent('UiBusy', { busy: false });
    if (!jail) {
      await settle(2500);
      assert.deepEqual(names(w), had, 'the walk and the fight stand');
      assert.deepEqual(changed(mine, doc(w, out)).filter((k) => k !== 'bounty'), [], 'nothing else of theirs changed');
    } else {
      out.c.sendEvent('WorldTimeRequest', { advanceHours: 24, reason: 'rest', slept: 24 });
      await settle(300);
      await w.walk(out, PRISON);
      await settle(2500);
      assert.equal(names(w).includes(`${FOE} fights`), true, 'the friend who stays has the fight to finish');
      await w.walk(out, CELL);
      await until(() => copies(w).some((v) => v.refKey === LED && v.follow !== undefined), 'the one they led walks with them again', 20_000);
    }
    // (finding 2530: whom they talk to is on the record, and the friend has begun a talk with the clerk since)
    assert.deepEqual(changed(before, doc(w, stays)), ['lastTalk'], 'nothing else in the record of the friend');
    assert.deepEqual(changed(stranger, doc(w, s)), [], 'nor of the stranger');
    for (const f of [stays, s]) assert.equal(eventsOf(f.c, 'PlayerArrest').length, 0, `${f.name} is not arrested`);
  });
}

test('2373: arrested in a duel or over a trade with a friend; the friend is wanted too and comes next', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), s = await w.join('Stranger');
  w.party(a, b);
  a.c.sendEvent('DuelRequest', { name: 'Stranger' });
  await settle(200);
  s.c.sendEvent('DuelRequest', { name: 'Avis' });
  const duel = (): boolean => { const v = eventsOf(w.peer, 'PvpPairs').at(-1)?.['v'] as Record<string, object> | undefined; return Object.values(v?.[a.id] ?? {}).map(Number).includes(s.id); };
  await until(duel, 'the simulator lets the two strike each other');
  a.c.sendEvent('TradeRequest', { name: 'Brannoc' });
  await b.c.waitEvent('TradeAsk');
  b.c.sendEvent('TradeAccept', { name: 'Avis' });
  await a.c.waitEvent('TradeState');
  await wanted(w, a, 40);
  await wanted(w, b, 60);
  await arrest(w, a);
  assert.equal(eventsOf(b.c, 'PlayerArrest').length, 0, 'the friend is not arrested with them');
  await arrest(w, b);
  assert.equal(eventsOf(a.c, 'TradeEnd').length, 0, 'the trade waits on the table');
  await settle(1500);
  assert.equal(duel(), true, 'and the duel goes on');
  a.c.sendEvent('CrimeUpdate', { bounty: 0, base: 40, oseq: 1 });
  await until(() => bounty(w, a) === 0, 'paid');
  assert.equal(bounty(w, b), 60, 'the fine of one pays nothing for the other');
  assert.equal(b.me.arrestBy !== undefined, true, 'who is still before the guard');
  b.c.sendEvent('CrimeUpdate', { bounty: 0, base: 60, oseq: 1 });
  await until(() => bounty(w, b) === 0, 'paid as well');
  await w.walk(a, PRISON);
  await b.c.waitEvent('TradeEnd');
  assert.equal(bounty(w, s), 0);
});

for (const by of ['a friend', 'a stranger']) {
  test(`2373: ${by} kills the guard while he waits for the answer`, async (t) => {
    const w = await groupWorld(t);
    const a = await w.join('Avis'), b = await w.join('Brannoc'), s = await w.join('Stranger');
    w.party(a, b);
    const killer = by === 'a friend' ? b : s;
    await wanted(w, a, 40);
    await arrest(w, a);
    a.c.sendEvent('UiBusy', { busy: true });
    await wanted(w, killer, 1000);
    w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(GUARD), deathNo: 1, killerPlayerId: killer.id, killedRecordId: 'imperial guard' });
    await a.c.waitEvent('ActorDeath');
    a.c.sendEvent('UiBusy', { busy: false }); // the page closes his window (Lua runner, finding 2373)
    await settle(300);
    assert.deepEqual([a, killer].map((f) => bounty(w, f)), [40, 1000], 'each their own crime');
    assert.equal(bounty(w, killer === b ? s : b), 0);
    // The next guard: the wanted one can be arrested again and pay him.
    await arrest(w, a, NEXT);
    a.c.sendEvent('CrimeUpdate', { bounty: 0, base: 40, oseq: 1 });
    await until(() => bounty(w, a) === 0, 'paid to the next one');
    assert.equal(bounty(w, killer), 1000);
  });

  test(`2373: the fine and the guard's death cross on the wire (${by})`, async (t) => {
    const w = await groupWorld(t);
    const a = await w.join('Avis'), b = await w.join('Brannoc'), s = await w.join('Stranger');
    w.party(a, b);
    await wanted(w, a, 40);
    await arrest(w, a);
    w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(GUARD), deathNo: 1, killerPlayerId: (by === 'a friend' ? b : s).id, killedRecordId: 'imperial guard' });
    await a.c.waitEvent('ActorDeath');
    await settle(12_000); // longer than the ten seconds a plain talk is good for
    a.c.sendEvent('CrimeUpdate', { bounty: 0, base: 40, oseq: 1 });
    await until(() => bounty(w, a) === 0 || eventsOf(a.c, 'CrimeUpdate').length > 0, 'an answer');
    assert.equal(bounty(w, a), 0, 'the gold is gone, so the crime is');
  });
}

test('2373: somebody kills the guard in their own world: whoever still sees him alive hears of no death, and is arrested by him as before', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), s = await w.join('Stranger');
  w.party(a, b);
  await settle(300);
  await wanted(w, a, 40);
  await arrest(w, a, 51);
  a.c.sendEvent('UiBusy', { busy: true });
  w.blow(s, 51);
  await until(() => copies(w).some((v) => v.refKey === FOE), 'the stranger fights a copy of him');
  w.copyDies(copies(w).find((v) => v.refKey === FOE)!.phase, 51, s);
  await s.c.waitEvent('ActorDeath');
  await settle(1000);
  for (const f of [a, b]) assert.deepEqual(eventsOf(f.c, 'ActorDeath'), [], `${f.name} sees him stand`);
  assert.equal(w.server.quests.arrestStands(a.me), true, 'and his arrest goes on');
  a.c.sendEvent('CrimeUpdate', { bounty: 0, base: 40, oseq: 1 });
  await until(() => bounty(w, a) === 0, 'paid to him');
});

for (const leads of ['the wolf', 'the friend']) {
  test(`2373: a known werewolf and a vampire in the party, ${leads} leads: their crime, their kind and the guard are theirs alone, the hand-in is everybody's`, async (t) => {
    const w = await groupWorld(t, {}, undefined, {
      'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
      'phase-quests.json': { errand: { name: 'e', kind: 'side', stages: [10, 50, 100], finishing: [100] } },
    });
    const wolf = await w.join('Wolf'), vamp = await w.join('Vampire'), f = await w.join('Friend'), s = await w.join('Stranger');
    if (leads === 'the wolf') w.party(wolf, vamp, f); else w.party(f, vamp, wolf);
    const all = [wolf, vamp, f, s];
    const says = async (x: Friend, index: number): Promise<void> => { for (const y of all) w.awake(y); x.c.sendEvent('JournalEntry', { questId: 'errand', index }); await settle(200); };
    const at = (x: Friend): number | undefined => w.server.playerStore.getCached(x.charId)?.journal?.['errand'];
    for (const x of [wolf, vamp, f]) await says(x, 10);
    await settle(1500);
    const before = [f, s].map((x) => doc(w, x));

    // The change is seen by a guard, and somebody has met the vampire.
    wolf.c.sendEvent('GlobalVarUpdate', { name: 'PCWerewolf', value: 1 });
    wolf.c.sendEvent('GlobalVarUpdate', { name: 'PCKnownWerewolf', value: 1 });
    wolf.c.sendEvent('CrimeUpdate', { bounty: 1000, base: 0, kind: 'werewolf', oseq: 1 });
    vamp.c.sendEvent('GlobalVarUpdate', { name: 'PCVampire', value: 1 });
    vamp.c.sendEvent('GlobalVarUpdate', { name: 'VampClan', value: 2 });
    await until(() => bounty(w, wolf) === 1000, 'the wolf is wanted');
    await settle(1500);
    assert.deepEqual([f, s].map((x, i) => changed(before[i]!, doc(w, x))), [[], []], 'nothing of it is on the friend or the stranger');
    assert.equal(bounty(w, vamp), 0);
    const known = eventsOf(w.peer, 'AvatarKnownWerewolf').filter((e) => e['on'] === true).map((e) => e['id']);
    assert.deepEqual([...new Set(known)], [wolf.id], 'the guards know one werewolf');

    // Each hands in in turn; the others stand there, whatever they are.
    await says(f, 50);
    assert.deepEqual([wolf, vamp, f, s].map(at), [50, 50, 50, undefined], 'helped along, wolf and vampire too');
    await arrest(w, wolf);
    await says(vamp, 100);
    assert.deepEqual([wolf, vamp, f, s].map(at), [100, 100, 100, undefined], 'the vampire\'s hand-in counts for all, also for one who stands before a guard');
    assert.deepEqual([vamp, f, s].map((x) => [eventsOf(x.c, 'PlayerArrest').length, bounty(w, x)]), [[0, 0], [0, 0], [0, 0]]);
    wolf.c.sendEvent('CrimeUpdate', { bounty: 0, base: 1000, oseq: 2 });
    await until(() => bounty(w, wolf) === 0, 'paid');
  });
}
