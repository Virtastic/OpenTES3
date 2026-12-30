// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 684 ([rules] partyAway = "together"): FRIENDS WHO GO ON WITHOUT THE LEADER share a world too (phase/partyphase.ts).
// Unset, everything is as it was: each stands in their own story.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PartyPhase, GRACE_MS, type PartyRef } from '../src/phase/partyphase';
import type { Player } from '../src/core/players';
import { contentRef, eventsOf, groupWorld, settle, until, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const HOLD = 10_000; // partyphase.ts AWAY_HOLD_MS
function fake(on = true) {
  const players = new Map<string, Player>(), needs = new Map<string, number>(); // 'who>than'
  const party: PartyRef = { id: 1, leader: 'a', members: [] };
  let now = 1_000_000;
  const talking = new Set<string>(), fights = new Set<string>(), looks = new Set<string>(), door = new Map<string, true | 'home'>();
  const pp = new PartyPhase({
    players: () => [...players.values()].filter((p) => p.inWorld), partyOf: (acct) => (party.members.includes(acct) ? party : undefined), anchorOf: (p) => p.leader,
    online: (acct) => { const p = players.get(acct); return p?.inWorld ? p : undefined; }, now: () => now,
    settled: (p) => !fights.has(p.accountKey), searching: (p) => looks.has(p.accountKey),
    talking: (p) => talking.has(p.accountKey), beyondDoor: (p) => door.get(p.accountKey) ?? false,
    ...(on ? { needsAway: (who: Player, than: Player) => needs.get(`${who.accountKey}>${than.accountKey}`) ?? 0 } : {}),
  });
  const add = (acct: string, cellKey: string): Player => {
    const p = { id: players.size + 1, name: acct, accountKey: acct, charId: acct.toUpperCase(), inWorld: true, cellKey } as unknown as Player;
    players.set(acct, p); party.members.push(acct);
    return p;
  };
  const worlds = (): string => [...players.values()].map((p) => pp.worldOf(p, p.cellKey!)).join('');
  return { pp, add, needs, party, talking, fights, looks, door, worlds, tick: (ms: number) => { now += ms; } };
}

test('684: away from the leader the first in join order is followed; the leader coming back takes all along; the switch off changes nothing', () => {
  for (const on of [true, false]) {
    const w = fake(on), a = w.add('a', '40,40'), b = w.add('b', '0,0'), c = w.add('c', '1,0'), d = w.add('d', '9,9');
    w.pp.refresh();
    assert.equal(w.worlds(), on ? 'ABBD' : 'ABCD');
    assert.equal(w.pp.awayLeadOf(c), on ? 'b' : undefined);
    assert.equal(w.pp.awayLeadOf(b), undefined);
    assert.deepEqual(w.pp.refresh(), [], 'and it stays so');
    a.cellKey = '0,0';
    w.pp.refreshFor(a);
    assert.equal(w.worlds(), 'AAAD');
    a.cellKey = '40,40'; // off again: the grace of the leader's world first
    w.pp.refreshFor(a);
    assert.equal(w.worlds(), 'AAAD');
    w.tick(GRACE_MS + 1);
    w.pp.refresh();
    assert.equal(w.worlds(), on ? 'ABBD' : 'ABCD');
    a.inWorld = false; // and offline is away
    w.pp.refresh();
    assert.equal(w.pp.worldOf(c, c.cellKey!), on ? 'B' : 'C');
    assert.equal(w.pp.worldOf(d, d.cellKey!), 'D');
  }
});

test('684: a step apart keeps the world for the grace window, then each has their own', () => {
  const w = fake(); w.add('a', '40,40'); w.add('b', '0,0'); const c = w.add('c', '0,0');
  w.pp.refresh();
  c.cellKey = '20,20';
  w.pp.refreshFor(c);
  assert.equal(w.pp.anchorCharOf(c), 'B');
  w.tick(GRACE_MS + 1);
  const s = w.pp.refresh();
  assert.deepEqual(s.map((x) => [x.player.name, x.from, x.to, x.reason]), [['c', 'B', undefined, 'apart']]);
});

test('684: nobody loses whom their own quest needs: theirs is the world, and where both need somebody each keeps their own', () => {
  const w = fake(); w.add('a', '40,40'); w.add('b', '0,0'); w.add('c', '0,0'); w.add('d', '0,0');
  w.needs.set('c>b', 2);
  w.pp.refresh();
  assert.equal(w.worlds(), 'ACCC', 'c is in the middle of a quest here');
  w.needs.clear();
  w.pp.refresh();
  assert.equal(w.worlds(), 'ACCC', 'whom the others follow already stays');
  w.needs.set('b>c', 2); w.needs.set('c>b', 2);
  w.pp.refresh();
  assert.equal(w.worlds(), 'ABCC');
  w.needs.clear(); w.needs.set('d>c', 1); w.needs.set('d>b', 1); // only to begin one: not the others' world, and not lost either
  w.pp.refresh();
  w.tick(HOLD);
  w.pp.refresh();
  assert.equal(w.worlds(), 'ACCD');
});

for (const why of ['fights', 'looks'] as const) test(`684: whoever ${why === 'fights' ? 'is in a fight' : 'has not searched the one they came for yet'} stays in the world they are in, their own or a friend's`, () => {
  const w = fake(); w.add('a', '40,40'); w.add('b', '0,0'); w.add('c', '0,0');
  w.needs.set('b>c', 2); w.needs.set('c>b', 2);
  w.pp.refresh();
  assert.equal(w.worlds(), 'ABC');
  w[why].add('c'); w.needs.delete('c>b'); // he is dead now
  for (let i = 0; i < 10; i++) { w.pp.refresh(); w.tick(2000); }
  assert.equal(w.worlds(), 'ABC', 'in the friend\'s world he has been dead for long');
  w[why].clear();
  w.pp.refresh();
  assert.equal(w.worlds(), 'ABB');
  w[why].add('c'); w.needs.set('c>b', 2);
  w.pp.refresh();
  assert.equal(w.worlds(), 'ABB', 'and in a friend\'s world the same');
  w[why].clear();
  w.pp.refresh();
  assert.equal(w.worlds(), 'ABC');
});

test('684: along the border of a cell the worlds do not change with every crossing', () => {
  const w = fake(); w.add('a', '40,40'); w.add('b', '0,0'); const c = w.add('c', '0,0');
  w.needs.set('b>c', 2);
  w.pp.refresh();
  assert.equal(w.worlds(), 'ABB');
  let changes = 0;
  for (let i = 0; i < 8; i++) {
    c.cellKey = i % 2 ? '0,0' : '1,0';
    if (i % 2) w.needs.delete('c>b'); else w.needs.set('c>b', 2); // somebody c's quest needs stands in the next cell
    changes += w.pp.refreshFor(c).length;
    w.tick(3000);
  }
  assert.deepEqual([w.worlds(), changes], ['ABC', 1], 'at once into their own, once');
  w.pp.refresh();
  w.tick(HOLD);
  assert.equal(w.pp.refresh().length, 1);
  assert.equal(w.worlds(), 'ABB', 'together again when it has held');
});

test('684: whom a member follows follows nobody, however long the chain', () => {
  const w = fake(); w.add('a', '40,40');
  for (const [k, x] of [['b', 0], ['c', 1], ['d', 2], ['e', 3]] as const) w.add(k, `${x},0`);
  w.pp.refresh();
  assert.equal(w.worlds(), 'ABBDD');
  w.tick(10_000);
  assert.deepEqual(w.pp.refresh(), []);
});

test('684: a talk is finished first; a fight before the leader\'s door stays one\'s own', () => {
  const w = fake(); w.add('a', '40,40'); w.add('b', '0,0'); w.add('c', '0,0');
  w.talking.add('c');
  w.pp.refresh();
  assert.equal(w.worlds(), 'ABC');
  w.talking.clear();
  w.pp.refresh();
  assert.equal(w.worlds(), 'ABB');
  w.door.set('c', 'home');
  w.pp.refresh();
  assert.equal(w.worlds(), 'ACC', 'the other comes into it');
  w.door.set('b', true); w.door.set('c', true); // the leader's world reaches out to them
  w.pp.refresh();
  assert.equal(w.worlds(), 'AAA');
});

const X = 'c:50:1', FAR = '40,40';
const tag = (w: GroupWorld, f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL);
const seen = (w: GroupWorld, f: Friend) => w.server.partyPhase.worldOf(f.me, CELL);
const live = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');
const three = async (t: Parameters<typeof groupWorld>[0], partyAway?: string) => {
  const w = await groupWorld(t, partyAway ? { rules: { partyAway } } : {});
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  assert.equal(w.server.phaseFacts.set(b.charId, CELL, 'c:80:1', { t: 'dead' }), true); // their stories differ here
  assert.equal(w.server.phaseFacts.set(c.charId, CELL, 'c:90:1', { t: 'dead' }), true);
  w.party(a, b, c);
  await until(() => [a, b, c].every((f) => seen(w, f) === a.charId), 'all in the leader\'s world');
  await w.walk(a, FAR);
  await until(() => [b, c].every((f) => seen(w, f) !== a.charId), 'the leader is gone');
  await settle(300);
  return { w, a, b, c };
};

test('684: on the server: the two see one fight, both kill him, and the page is told whose story it is', async (t) => {
  const { w, a, b, c } = await three(t, 'together');
  assert.deepEqual([seen(w, b), seen(w, c), tag(w, c)], [b.charId, b.charId, tag(w, b)]);
  const told = eventsOf(c.c, 'PhaseShift').at(-1)!;
  assert.deepEqual([told['viewing'], told['anchorName'], told['youAnchor']], ['party', 'Brannoc', false]);
  assert.deepEqual([eventsOf(b.c, 'PhaseShift').at(-1)!['viewing'], eventsOf(b.c, 'PhaseShift').at(-1)!['anchorName']], ['own', 'Avis']);
  w.blow(c, 50);
  await until(() => live(w).length === 1, 'one fight');
  assert.deepEqual([live(w)[0]!.phase, live(w)[0]!.phase], [tag(w, b), tag(w, c)]);
  w.copyDies(tag(w, b)!, 50, c);
  const fact = (f: Friend, ref: string) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[ref]?.t;
  await until(() => fact(b, X) === 'dead' && fact(c, X) === 'dead', 'dead for both');
  assert.equal(fact(a, X), undefined, 'not for the leader, far away');
  assert.deepEqual([fact(b, 'c:90:1'), fact(c, 'c:80:1')], [undefined, undefined], 'nobody\'s own story took anything over');
  await w.walk(a, CELL);
  await until(() => [b, c].every((f) => seen(w, f) === a.charId), 'and with the leader again');
});

test('684: on the server: whoever has just killed the one they came for searches him before they share the other\'s world', async (t) => {
  const row = (quest: string) => [{ quest, index: 50, source: 'info:x:1', asks: 10 }];
  const w = await groupWorld(t, { rules: { partyAway: 'together' } }, { [CELL]: { 'c:50:0': { id: 'outlaw', stages: ['bounty:50'] }, 'c:51:0': { id: 'other', stages: ['feud:50'] } } },
    { 'story-kills.json': { outlaw: row('bounty'), other: row('feud') }, 'victim-refs.json': { [CELL]: { 'c:50:0': 'outlaw', 'c:51:0': 'other' } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  for (const [f, quest, ref, rec] of [[b, 'feud', X, 'outlaw'], [c, 'bounty', 'c:51:1', 'other']] as const) { // each has killed whom the other's quest wants
    assert.equal(w.server.phaseFacts.set(f.charId, CELL, ref, { t: 'dead' }), true);
    w.server.playerStore.update(f.charId, (d) => { (d.kills ??= {})[rec] = 1; }, 'now');
    f.c.sendEvent('JournalEntry', { questId: quest, index: 10 });
    await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[quest] === 10, quest);
  }
  await w.walk(a, FAR);
  w.party(a, b, c);
  await settle(2500);
  assert.deepEqual([seen(w, b), seen(w, c)], [b.charId, c.charId], 'both need somebody: each in their own');
  w.awake(c);
  w.blow(c, 50, 'outlaw');
  await until(() => live(w).length === 1, 'the fight');
  const phase = live(w)[0]!.phase, gear = [{ id: 'the_ring', n: 1 }];
  w.copyDies(phase, 50, c, 'outlaw');
  await w.peer.waitEvent('ContainerSeedAsk');
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, vphase: phase, contents: gear });
  await until(() => w.server.playerStore.getCached(c.charId)?.kills?.['outlaw'] === 1, 'the kill');
  await settle(HOLD + 3000);
  assert.equal(seen(w, c), c.charId, 'not searched yet');
  c.c.inbox.events.length = 0;
  c.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] });
  await until(() => eventsOf(c.c, 'ContainerState').length > 0, 'the body');
  assert.deepEqual((eventsOf(c.c, 'ContainerState').at(-1)!['items'] as { id: string; n: number }[]).map((i) => ({ id: i.id, n: i.n })), gear);
  await until(() => seen(w, c) === b.charId, 'and then the two are together', 30_000);
});

test('684: on the server, unset: each in their own story, as before', async (t) => {
  const { w, b, c } = await three(t);
  await settle(2500);
  assert.deepEqual([seen(w, b), seen(w, c)], [b.charId, c.charId]);
});
