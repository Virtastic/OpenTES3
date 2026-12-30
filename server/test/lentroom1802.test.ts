// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1802: "I HAVE DONE THIS ONE, I WILL HELP YOU." The leader killed the target of a quest some time ago; the friend
// whose quest asks for that death now comes along, and a party is in its leader's world: a corpse, or nobody. With [rules]
// partyTarget = "needed" the room is the friend's while they are there. Off ("leader") everything is as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PartyPhase } from '../src/phase/partyphase';
import type { Player } from '../src/core/players';
import { TestClient } from './helpers';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const FAR = '6,6', KEY = 'c:50:1';
const TABLES = {
  'story-kills.json': { outlaw: [{ quest: 'bounty', index: 50, source: 'info:x:1', asks: 10 }], other: [{ quest: 'feud', index: 50, source: 'info:y:1', asks: 10 }] },
  'victim-refs.json': { [CELL]: { 'c:50:0': 'outlaw', 'c:51:0': 'other' } },
};
const REFS = { [CELL]: { 'c:50:0': { id: 'outlaw', stages: ['bounty:50'] }, 'c:51:0': { id: 'other', stages: ['feud:50'] } } };
type T = Parameters<typeof groupWorld>[0];
const world = (t: T, partyTarget?: string) => groupWorld(t, partyTarget ? { rules: { partyTarget } } : {}, REFS, TABLES);
const quest = async (w: GroupWorld, f: Friend, index = 10, q = 'bounty'): Promise<void> => {
  f.c.sendEvent('JournalEntry', { questId: q, index });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[q] === index, `${f.name} at ${index}`);
};
const seen = (w: GroupWorld, f: Friend): string | undefined => w.server.partyPhase.worldOf(f.me, CELL);
const fact = (w: GroupWorld, f: Friend, key = KEY) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[key]?.t;
const kills = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.kills?.['outlaw'] ?? 0;
/** They killed it before this evening: the record's two halves. */
const killedBefore = (w: GroupWorld, f: Friend, key = KEY, rec = 'outlaw'): void => {
  assert.equal(w.server.phaseFacts.set(f.charId, CELL, key, { t: 'dead' }), true);
  w.server.playerStore.update(f.charId, (d) => { (d.kills ??= {})[rec] = 1; }, 'now');
};
const GEAR = [{ id: 'gold_001', n: 2000 }, { id: 'the_ring', n: 1 }];
const open = async (f: Friend, answer?: () => Promise<void>): Promise<{ id: string; n: number }[] | undefined> => {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] });
  await answer?.();
  await settle(300);
  return (eventsOf(f.c, 'ContainerState').pop()?.['items'] as { id: string; n: number }[] | undefined)?.map((i) => ({ id: i.id, n: i.n }));
};
let deaths = 0;
const die = (w: GroupWorld, by: Friend[], vphase?: string): void => w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, deathNo: ++deaths,
  killedRecordId: 'outlaw', killerPlayerId: by[0]!.id, hitters: by.map((f) => f.id), x: 4096, y: 4096, z: 0, rotZ: 0, ...(vphase ? { vphase } : {}) });

test('1802: "leader" (the default): the friend is in the leader\'s world, where the target is dead', async (t) => {
  const w = await world(t);
  const lead = await w.join('Lead'), friend = await w.join('Friend');
  killedBefore(w, lead); await quest(w, friend);
  w.party(lead, friend);
  await settle(2500);
  assert.deepEqual([seen(w, lead), seen(w, friend)], [lead.charId, lead.charId]);
});

test('1802: "needed": leader, friend and a third are in the friend\'s world; the kill is the friend\'s, once; then the room is the leader\'s again', async (t) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), friend = await w.join('Friend'), third = await w.join('Third');
  killedBefore(w, lead); await quest(w, lead, 100); await quest(w, friend);
  await w.walk(friend, FAR);
  w.party(lead, friend, third);
  await settle(2500);
  assert.deepEqual([seen(w, lead), seen(w, third)], [lead.charId, lead.charId], 'the friend is not there: the leader\'s');
  for (const f of [lead, friend, third]) f.c.inbox.events.length = 0;
  await w.walk(friend, CELL);
  await until(() => [lead, friend, third].every((f) => seen(w, f) === friend.charId), 'all three in the friend\'s world');
  const shift = (await lead.c.waitEvent('PhaseShift')).value as { viewing: string; anchorName: string; reason: string };
  assert.deepEqual([shift.viewing, shift.anchorName, shift.reason], ['party', 'Friend', 'joined'], 'the page says whose story it is, as after a Sync Up');
  assert.ok(eventsOf(lead.c, 'ObjectEnabled').some((e) => e['enabled'] === true && JSON.stringify(e['ref']).includes('"index":50')), 'he stands on the leader\'s screen');

  // The leader strikes first: a private fight in the friend's world, with all who are there.
  for (const f of [lead, friend, third]) w.awake(f);
  w.blow(lead, 50, 'outlaw');
  await until(() => fact(w, friend) === 'forked', 'the friend is in the fight');
  const phase = w.server.world.variants.inCell(CELL)[0]!.phase;
  assert.equal(w.server.world.avatarPhaseKey(lead.me, CELL), phase, 'the leader fights the same copy');
  const items = JSON.stringify(w.server.playerStore.getCached(lead.charId)?.inventory ?? []), journal = JSON.stringify(w.server.playerStore.getCached(lead.charId)?.journal);
  die(w, [lead], phase);
  await w.peer.waitEvent('ContainerSeedAsk');
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, vphase: phase, contents: GEAR });
  await until(() => fact(w, friend) === 'dead', 'the friend\'s kill');
  await settle(500);
  assert.deepEqual([kills(w, lead), kills(w, friend)], [1, 1], 'counted for the friend, not twice for the leader');
  assert.equal(fact(w, lead), 'dead');
  assert.deepEqual([JSON.stringify(w.server.playerStore.getCached(lead.charId)?.inventory ?? []), JSON.stringify(w.server.playerStore.getCached(lead.charId)?.journal)], [items, journal], 'nothing given to the leader a second time');
  await settle(2500);
  assert.equal(seen(w, lead), friend.charId, 'time to search the body');
  assert.deepEqual(await open(friend), GEAR, 'the friend\'s body');
  assert.deepEqual([await open(third), await open(lead)], [GEAR, undefined], 'a helper\'s own copy, as ever; none for the leader, who has had theirs');
  await w.walk(friend, FAR);
  await until(() => seen(w, lead) === lead.charId && seen(w, third) === lead.charId, 'the leader\'s again');
  await w.walk(friend, CELL);
  await settle(2500);
  assert.equal(seen(w, friend), lead.charId, 'nobody left to kill: the leader\'s world, as ever');
});

test('1802: not when the quest asks for nothing here, nor at the cost of the leader\'s own quarry; leaving the party ends it', async (t) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), friend = await w.join('Friend');
  killedBefore(w, lead); await quest(w, friend, 5);
  w.party(lead, friend);
  await settle(2500);
  assert.equal(seen(w, friend), lead.charId, 'their quest does not ask for him yet');
  killedBefore(w, friend, 'c:51:1', 'other'); await quest(w, lead, 10, 'feud');
  await quest(w, friend, 10);
  await settle(2500);
  assert.equal(seen(w, friend), lead.charId, 'the leader would lose the one they came for');
  await quest(w, lead, 50, 'feud');
  await until(() => seen(w, lead) === friend.charId, 'free to help now');
  assert.equal(w.server.social.partyLeave(friend.me.accountKey), 'ok');
  await until(() => seen(w, lead) === lead.charId && seen(w, friend) === friend.charId, 'each in their own');
});

test('1802: two who need him: the first, then the second, one death each', async (t) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), one = await w.join('One'), two = await w.join('Two');
  killedBefore(w, lead); await quest(w, one); await quest(w, two);
  await w.walk(two, FAR);
  w.party(lead, one, two);
  await until(() => seen(w, lead) === one.charId, 'the first one\'s');
  killedBefore(w, one); // while the second is away
  await w.walk(two, CELL);
  await until(() => [lead, one, two].every((f) => seen(w, f) === two.charId), 'now the second one\'s, although the first is still there');
});

test('1802: not begun while anybody there fights or talks; it outlasts a doorway, not a longer way; no switch, no change', () => {
  const run = (on: boolean) => {
    let now = 1_000_000, busy = '', looks = '', talks = '', hut = 'hut', lead = 'a';
    const wants = new Set(['b']);
    const mk = (acct: string, id: number): Player => ({ id, name: acct, accountKey: acct, charId: `char-${acct}`, inWorld: true, cellKey: 'hut' }) as unknown as Player;
    const ps = [mk('a', 1), mk('b', 2), mk('c', 3)], party = { id: 1, leader: 'a', members: ['a', 'b', 'c'] };
    const pp = new PartyPhase({ players: () => ps, partyOf: () => party, anchorOf: () => lead, online: (x) => ps.find((p) => p.accountKey === x), viewAs: () => undefined, now: () => now,
      ...(on ? { needsHere: (p: Player) => (wants.has(p.accountKey) && p.cellKey === hut ? 2 : 0), settled: (p: Player) => p.accountKey !== busy, searching: (p: Player) => p.accountKey === looks, talking: (p: Player) => p.accountKey === talks } : {}) });
    const look = (ms = 0): string => { now += ms; pp.refresh(); return ps.map((p) => pp.worldOf(p, p.cellKey!)!.slice(5)).join(''); };
    return { ps, wants, look, busy: (x: string) => { busy = x; }, looks: (x: string) => { looks = x; }, talks: (x: string) => { talks = x; }, here: (x: string) => { hut = x; }, lead: (x: string) => { lead = x; } };
  };
  const w = run(true);
  w.busy('c');
  assert.equal(w.look(), 'aaa', 'somebody is in a fight: not now');
  w.busy('');
  assert.equal(w.look(2000), 'bbb');
  w.busy('a');
  assert.equal(w.look(2000), 'bbb', 'it is not taken back for a fight');
  (w.ps[1] as { cellKey: string }).cellKey = 'yard';
  assert.equal(w.look(1000)[0], 'b', 'one step out of the door');
  assert.equal(w.look(2000), 'aba', 'gone: the leader\'s room again');
  assert.equal(run(false).look(), 'aaa');
  // The friend walks out while somebody is in a talk: it is taken back when the talk is over.
  for (const who of ['a', 'c']) {
    const u = run(true);
    assert.equal(u.look(), 'bbb');
    u.talks(who);
    (u.ps[1] as { cellKey: string }).cellKey = 'yard';
    assert.equal(u.look(1000), 'bbb');
    assert.equal(u.look(30_000), 'bbb', `${who} is talking`);
    u.talks('');
    assert.equal(u.look(100), 'aba', 'the talk is over');
  }
  // Outdoors: they have him, and step over the next cell border, still near.
  const o = run(true);
  for (const p of o.ps) (p as { cellKey: string }).cellKey = '0,0';
  o.here('0,0');
  assert.equal(o.look(), 'bbb');
  o.wants.delete('b'); o.talks('a');
  (o.ps[1] as { cellKey: string }).cellKey = '1,0';
  assert.equal(o.look(30_000), 'bbb', 'the leader is talking');
  o.talks('');
  assert.equal(o.look(100), 'aaa', 'the talk is over');
  // Two who need him: the first keeps the room until they have searched him, or gone.
  const v = run(true);
  assert.equal(v.look(), 'bbb');
  v.wants.delete('b'); v.wants.add('c'); v.looks('b');
  assert.equal(v.look(60_000), 'bbb', 'not searched yet');
  v.looks('');
  assert.equal(v.look(), 'ccc', 'searched');
  // The lead is handed on in the middle of the fight: he stands on every screen as before.
  for (const [who, how] of [['b', 'busy'], ['c', 'busy'], ['b', 'looks']] as const) {
    const u = run(true);
    assert.equal(u.look(), 'bbb');
    u[how](who); u.lead('c');
    if (how === 'looks') u.wants.delete('b');
    assert.equal(u.look(2000), 'bbb', `${how} ${who}: the fight goes on`);
    assert.equal(u.look(2000), 'bbb');
    u[how]('');
    assert.equal(u.look(2000), 'bbb', 'and the room is still theirs');
    (u.ps[1] as { cellKey: string }).cellKey = 'yard';
    u.look(1000);
    assert.equal(u.look(2000), 'cbc', 'until they go: the new leader\'s');
  }
  const own = run(true);
  own.look(); own.busy('b'); own.lead('b');
  assert.equal(own.look(), 'bbb', 'the borrower leads now');
});

test('1802: an enemy who attacks everybody (no private fight): one kill for the friend, none again for the leader, and nothing for them on the body', async (t) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), friend = await w.join('Friend'), third = await w.join('Third');
  killedBefore(w, lead); await quest(w, lead, 100); await quest(w, friend);
  w.party(lead, friend, third);
  await until(() => [lead, third].every((f) => seen(w, f) === friend.charId), 'the friend\'s');
  for (const f of [lead, friend, third]) w.awake(f);
  die(w, [lead, friend, third]);
  await until(() => kills(w, friend) === 1, 'the friend\'s kill');
  await settle(400);
  assert.equal(kills(w, lead), 1);
  // Everybody who killed him searches a copy of their own (OT3-82); the leader has had theirs, and finds nothing on it.
  assert.deepEqual(await open(friend, async () => {
    await w.peer.waitEvent('ContainerSeedAsk');
    w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: GEAR });
  }), GEAR);
  assert.deepEqual([await open(third), await open(lead)], [GEAR, []]);
  for (const f of [lead, friend, third]) assert.equal(fact(w, f) === 'dead', true, f.name);
});

/** The simulator as it is: says what lies on a body when it is asked, and stands up whom it is told to. */
const simulator = (t: T, w: GroupWorld, gear = GEAR): { stoodUp: () => number } => {
  let up = 0;
  const timer = setInterval(() => {
    const box = w.peer.inbox.events;
    for (let i = box.length - 1; i >= 0; i--) {
      const e = box[i]!, v = e.value as { cellKey?: string; vphase?: string; corpse?: number };
      if (v?.cellKey !== CELL || (e.name !== 'ContainerSeedAsk' && e.name !== 'ActorRevive')) continue;
      box.splice(i, 1);
      if (e.name === 'ActorRevive') { up++; w.peer.sendEvent('ActorRevive', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch }); }
      else w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: gear, ...(v.vphase ? { vphase: v.vphase } : {}), ...(v.corpse !== undefined ? { corpse: v.corpse } : {}) });
    }
  }, 20);
  t.after(() => clearInterval(timer));
  return { stoodUp: () => up };
};
/** Leader (killed him before), One and Two; the room is One's, and One kills him while Two is not at the keyboard (no credit). */
const twoWhoNeedHim = async (t: T) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), one = await w.join('One'), two = await w.join('Two'), all = [lead, one, two];
  killedBefore(w, lead); await quest(w, one); await quest(w, two);
  w.party(lead, one, two);
  await until(() => all.every((f) => seen(w, f) === one.charId), 'the first one\'s');
  for (const f of all) w.awake(f);
  w.awake(two, false);
  die(w, [one]);
  await until(() => kills(w, one) === 1, 'the first one\'s kill');
  assert.deepEqual([kills(w, two), fact(w, two)], [0, undefined], 'the second is not credited');
  return { w, lead, one, two, all };
};

test('1802: two who need him, only the first is credited: the room is theirs until they have searched him, then the second one\'s; a ring each', async (t) => {
  const { w, lead, one, two, all } = await twoWhoNeedHim(t), sim = simulator(t, w);
  await settle(4000);
  assert.deepEqual(all.map((f) => seen(w, f)), all.map(() => one.charId), 'they have not searched him yet');
  assert.deepEqual(await open(one), GEAR, 'the first one\'s body, with the ring');
  await until(() => all.every((f) => seen(w, f) === two.charId), 'now the second one\'s');
  await until(() => sim.stoodUp() > 0, 'he stands up for the second');
  for (const f of all) w.awake(f);
  await settle(300);
  die(w, [two, lead]);
  await until(() => kills(w, two) === 1, 'the second one\'s kill');
  await settle(500);
  assert.deepEqual([kills(w, one), kills(w, lead)], [1, 1]);
  assert.deepEqual([await open(two), await open(lead)], [GEAR, []], 'theirs; nothing a second time for the leader');
  assert.deepEqual(await open(one), GEAR, 'the first one took nothing: it still lies there');
});

test('1802: the first friend goes without searching him: the room is the second one\'s, and the first one\'s body waits', async (t) => {
  const { w, lead, one, two } = await twoWhoNeedHim(t), sim = simulator(t, w);
  await w.walk(one, FAR);
  await until(() => [lead, two].every((f) => seen(w, f) === two.charId), 'the second one\'s');
  await until(() => sim.stoodUp() > 0, 'he stands up for the second');
  for (const f of [lead, two]) w.awake(f);
  await settle(300);
  die(w, [two, lead]);
  await until(() => kills(w, two) === 1, 'the second one\'s kill');
  assert.deepEqual([await open(two), await open(lead)], [GEAR, []]);
  await w.walk(one, CELL);
  await settle(500);
  assert.deepEqual(await open(one), GEAR, 'what they came for');
});

test('2450: he stands up for the friend whose room it has become, once: who is killed again in their room, and not by them, stays down for two hours', async (t) => {
  const { w, one, two, all } = await twoWhoNeedHim(t), sim = simulator(t, w);
  await open(one);
  await until(() => all.every((f) => seen(w, f) === two.charId), 'the second one\'s');
  await until(() => sim.stoodUp() === 1, 'he stands up for the second');
  // He attacks, the second is still not at the keyboard, and the first one strikes him down again.
  for (let i = 1; i < 3; i++) {
    for (const f of all) w.awake(f);
    w.awake(two, false);
    await settle(300);
    die(w, [one]);
    await settle(8000);
    assert.deepEqual([kills(w, two), kills(w, one), seen(w, one), sim.stoodUp()], [0, 1, two.charId, i], 'not every few seconds');
    w.server.api.world.advanceTime(2.1);
    await until(() => sim.stoodUp() === i + 1, 'after the two hours');
  }
});

test('1802: killed again before the first friend had looked and before he was their own: that body is not emptied for them', async (t) => {
  const { w, lead, one, two, all } = await twoWhoNeedHim(t);
  await w.walk(one, FAR); // out of the door and in again: the room is the second one's now
  await until(() => [lead, two].every((f) => seen(w, f) === two.charId), 'the second one\'s');
  await w.walk(one, CELL);
  await until(() => seen(w, one) === two.charId, 'the first one is back');
  for (const f of all) w.awake(f);
  die(w, [two, lead]); // the simulator's second death with no rising in between
  await until(() => kills(w, two) === 1, 'the second one\'s kill');
  simulator(t, w);
  await settle(300);
  assert.deepEqual([await open(two), await open(one), await open(lead)], [GEAR, GEAR, []]);
  assert.equal(kills(w, one), 1);
});

// From the review of 24 December: THE LEADER'S LINE DROPS IN MID-FIGHT, or the lead goes to the borrower and back. The loan was gone, a new one
// waits for the end of the fight, and the friend stood in the leader's world, where the enemy is long dead.
test('1802: the loan and the fight: a lost line, the lead to the borrower and back, a new leader with a quarry of their own, a leader who walks in', () => {
  const rig = () => {
    let now = 1_000_000;
    const at = { lead: 'a', looks: '', talks: '', off: new Set<string>(), busy: new Set<string>(), needs: new Map([['b', 2]]) };
    const mk = (acct: string, id: number): Player => ({ id, name: acct, accountKey: acct, charId: `char-${acct}`, inWorld: true, cellKey: 'hut' }) as unknown as Player;
    const ps = [mk('a', 1), mk('b', 2), mk('c', 3)], on = (): Player[] => ps.filter((p) => !at.off.has(p.accountKey)), party = { id: 1, leader: 'a', members: ['a', 'b', 'c'] };
    const pp = new PartyPhase({ players: on, partyOf: () => party, anchorOf: () => at.lead, online: (x) => on().find((p) => p.accountKey === x), viewAs: () => undefined, now: () => now,
      needsHere: (p) => at.needs.get(p.accountKey) ?? 0, settled: (p) => !at.busy.has(p.accountKey) && p.accountKey !== at.talks, searching: (p) => p.accountKey === at.looks, talking: (p) => p.accountKey === at.talks });
    const look = (ms = 2000): string => { now += ms; pp.refresh(); return ps.map((p) => (at.off.has(p.accountKey) ? '-' : pp.worldOf(p, p.cellKey!)!.slice(5))).join(''); };
    const go = (acct: string, cell: string | undefined): void => { (ps.find((p) => p.accountKey === acct) as { cellKey?: string }).cellKey = cell; };
    return { at, look, go };
  };
  for (const who of ['b', 'c']) {
    const w = rig();
    assert.equal(w.look(), 'bbb');
    w.at.busy.add(who); w.at.off.add('a');
    assert.equal(w.look(), '-bb', `${who} fights on, the leader's line is down`);
    assert.equal(w.look(60_000), '-bb');
    w.go('a', undefined); w.at.off.clear();
    assert.equal(w.look(), 'abb', 'logged in, and nowhere yet');
    w.go('a', 'hut');
    assert.equal(w.look(), 'bbb', 'back beside them');
  }
  // It ends with the fight, whoever is away.
  const over = rig();
  over.look(); over.at.busy.add('b'); over.at.off.add('a'); over.look();
  over.at.busy.clear();
  assert.equal(over.look(), '-bc', 'each in their own again');
  over.at.needs.clear(); over.at.off.clear();
  assert.equal(over.look(), 'aaa', 'and he is dead: the leader\'s world');
  // Not searched yet; and back, but somewhere else.
  const looks = rig();
  looks.look(); looks.at.looks = 'b'; looks.at.needs.clear(); looks.at.off.add('a');
  assert.equal(looks.look(), '-bb');
  looks.go('a', 'yard'); looks.at.off.clear();
  assert.equal(looks.look(100), 'abc', 'not a moment in a room they are not in');
  // The lead goes to the borrower, and back.
  const lead = rig();
  lead.look(); lead.at.busy.add('b');
  for (const to of ['b', 'a', 'b', 'a']) { lead.at.lead = to; assert.equal(lead.look(), 'bbb', `${to} leads`); }
  lead.at.busy.clear();
  assert.equal(lead.look(), 'bbb', 'still theirs: he is not dead yet');
  // A new leader who has somebody to kill here as well is asked when the fight is over, once.
  for (const [n, then] of [[2, 'ccc'], [1, 'bbb'], [0, 'bbb']] as const) {
    const w = rig();
    w.look(); w.at.busy.add('b'); w.at.needs.set('c', n); w.at.lead = 'c';
    assert.equal(w.look(), 'bbb', 'not in the fight');
    w.at.busy.clear();
    assert.equal(w.look(), then, `their own quarry: ${n}`);
    if (then === 'ccc') continue;
    w.at.needs.set('c', 2);
    assert.equal(w.look(), 'bbb', 'once');
  }
  const done = rig();
  done.look(); done.at.looks = 'b'; done.at.needs.clear(); done.at.needs.set('c', 1); done.at.lead = 'c';
  assert.equal(done.look(), 'bbb');
  done.at.looks = '';
  assert.equal(done.look(), 'ccc', 'searched: now the leader\'s');
  // The leader walks in on the friend's fight: the friend's world stays as it is. Not when it is the leader who fights.
  for (const [busy, then] of [[['b'], 'bbb'], [['b', 'c'], 'bbb'], [['a', 'b'], 'aaa'], [['c'], 'aaa']] as const) {
    const w = rig();
    w.go('a', 'yard');
    assert.equal(w.look(), 'abc');
    for (const x of busy) w.at.busy.add(x);
    w.look(); w.go('a', 'hut');
    assert.equal(w.look(), then, `${busy.join(' and ')} in a fight`);
  }
  // Two who may have the room: the one who fights in their own world comes before the party's order, also when they could only begin a quest here.
  // (The next look: nobody else's turn before that fight is over.) Both fight: one room has one world, the first one's in the party's order.
  for (const [needs, busy, then] of [[[2, 2], ['c'], 'ccc'], [[2, 1], ['c'], 'ccc'], [[1, 2], ['b'], 'bbb'], [[2, 2], ['b', 'c'], 'bbb'], [[1, 2], ['b', 'c'], 'ccc'], [[2, 2], [], 'bbb']] as const) {
    const w = rig();
    w.at.needs.set('b', needs[0]); w.at.needs.set('c', needs[1]);
    w.go('a', 'yard'); w.look();
    for (const x of busy) w.at.busy.add(x);
    w.look(); w.go('a', 'hut');
    assert.equal(w.look(), then, `needs ${needs.join(' and ')}, in a fight: ${busy.join(' and ') || 'nobody'}`);
    assert.equal(w.look(), then);
  }
  // One talks and one fights: the fight comes first, whatever the order. Who only talks still comes before who does neither.
  for (const [talks, busy, needs, then] of [['b', ['c'], [2, 2], 'c'], ['b', ['c'], [2, 1], 'c'], ['c', ['b'], [2, 2], 'b'], ['c', [], [2, 2], 'c']] as const) {
    const w = rig();
    w.at.needs.set('b', needs[0]); w.at.needs.set('c', needs[1]);
    w.go('a', 'yard'); w.look();
    for (const x of busy) w.at.busy.add(x);
    w.at.talks = talks; w.look(); w.go('a', 'hut');
    const got = w.look(), it = { b: 1, c: 2 };
    assert.deepEqual([got[0], got[it[then]], got[it[talks]]], [then, then, talks], `${talks} talks, in a fight: ${busy.join() || 'nobody'}; and whoever talks ends it in their own world`);
    w.at.talks = '';
    assert.equal(w.look(), then.repeat(3), 'the talk is over');
  }
  // Outdoors: he is dead and searched, another of them still fights, and the borrower steps over the cell border.
  const step = rig();
  for (const x of ['a', 'b', 'c']) step.go(x, '0,0');
  assert.equal(step.look(), 'bbb');
  step.at.needs.clear(); step.at.busy.add('c'); step.go('b', '1,0');
  assert.equal(step.look(), 'bbb', 'the fight goes on');
  assert.equal(step.look(30_000), 'bbb');
  step.at.busy.clear();
  assert.equal(step.look(), 'aaa', 'it is over');
  // The leader goes back and forth over a cell border beside the friend's fight: the friend's world is the friend's all the time.
  const edge = rig();
  edge.go('a', '2,0'); edge.go('b', '0,0'); edge.go('c', '0,0'); edge.look();
  edge.at.busy.add('b');
  for (const ms of [100, 700, 1400, 1600, 5000]) for (const cell of ['1,0', '2,0', '1,0', '2,0']) {
    edge.go('a', cell);
    const got = edge.look(ms);
    assert.equal(got[1], 'b', `${cell} after ${ms} ms`);
    if (cell === '1,0') assert.equal(got, 'bbb'); else assert.equal(edge.look(ms)[1], 'b', 'and the loan is over, or not yet');
  }
  edge.look(5000);
  assert.equal(edge.look(), 'abc', 'the leader is gone: each in their own');
});

/** They strike: in a fight for the next ten seconds. */
const strike = (w: GroupWorld, ...who: Friend[]): void => { for (const f of who) f.c.sendEvent('CombatHit',
  { target: { ref: contentRef(50), cellKey: CELL, epoch: w.epoch }, damage: { health: 1 }, attack: { type: 'chop' }, successful: true, strength: 1, sourceType: 'melee', weapon: 'iron_dagger' }); };
/** For so long none of them sees another world than `whose`, not for a moment. */
const steady = async (w: GroupWorld, whose: Friend, who: Friend[], what: string, ms = 2600): Promise<void> => {
  for (const end = Date.now() + ms; Date.now() < end; await settle(25)) assert.deepEqual(who.map((f) => seen(w, f)), who.map(() => whose.charId), what);
};
const again = async (t: T, w: GroupWorld, f: Friend): Promise<Friend> => {
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  c.sendCellChange(CELL, 4096, 4096, 0);
  const me = () => w.server.roster.inWorld().find((p) => p.name === f.name && p.cellKey === CELL);
  await until(() => me() !== undefined, `${f.name} is back`);
  return { ...f, c, id: me()!.id, me: me()! };
};
for (const how of ['shared', 'private'] as const) for (const what of ['the leader loses the line and is back', 'the lead goes to the friend and back'] as const) test(`1802: ${what} in the middle of a ${how} fight: the enemy stays before the friend`, async (t) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), friend = await w.join('Friend'), third = await w.join('Third'), both = [friend, third];
  killedBefore(w, lead); await quest(w, friend);
  w.party(lead, friend, third);
  await until(() => [lead, ...both].every((f) => seen(w, f) === friend.charId), 'the friend\'s');
  for (const f of [lead, ...both]) w.awake(f);
  strike(w, ...both);
  if (how === 'private') {
    w.blow(friend, 50, 'outlaw');
    await until(() => w.server.forks.all().length === 1 && fact(w, friend) === 'forked', 'their own fight');
  }
  await settle(300);
  const fights = () => w.server.forks.all().map((f) => [f.id, f.phase]), was = fights();
  if (how === 'private') w.peer.sendEvent('ActorStatsDynamic', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: was[0]![1]!, hp: { c: 33, b: 100 } });
  let now = lead;
  if (what.startsWith('the leader')) {
    lead.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Lead'), 'the line is down');
    await steady(w, friend, both, 'the leader is away');
    strike(w, ...both);
    now = await again(t, w, lead);
  } else {
    assert.equal(w.server.social.partyLead(lead.me, friend.me.accountKey), 'ok');
    await steady(w, friend, [lead, ...both], 'the friend leads');
    strike(w, ...both);
    assert.equal(w.server.social.partyLead(friend.me, lead.me.accountKey), 'ok');
  }
  await until(() => seen(w, now) === friend.charId, 'the leader in the friend\'s world');
  await steady(w, friend, [now, ...both], 'the fight goes on', 4500);
  if (how === 'private') {
    assert.deepEqual(fights(), was, 'the same fight');
    const copies = w.server.world.variants.inCell(CELL).filter((v) => v.state === 'live');
    assert.deepEqual(copies.map((v) => [v.phase, v.stats?.hp?.c]), [[was[0]![1], 33]], 'one enemy, with his wounds');
    assert.deepEqual([now, ...both].map((f) => w.server.world.avatarPhaseKey(f.me, CELL)), [now, ...both].map(() => was[0]![1]), 'all three stand in it');
  }
  for (const f of [now, ...both]) w.awake(f);
  die(w, [friend], how === 'private' ? was[0]![1] : undefined);
  await until(() => kills(w, friend) === 1, 'the friend\'s kill');
  assert.equal(kills(w, now), 1, 'not a second one for the leader');
  await w.walk(friend, FAR);
  await until(() => seen(w, now) === lead.charId && seen(w, third) === lead.charId, 'and the room is the leader\'s again');
});

test('1802: the leader walks in on the friend\'s fight: he stays before the friend, and stands up before the leader', async (t) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), friend = await w.join('Friend');
  killedBefore(w, lead); await quest(w, friend);
  await w.walk(lead, FAR);
  w.party(lead, friend);
  strike(w, friend);
  await settle(300);
  await w.walk(lead, CELL);
  await steady(w, friend, [friend], 'their own world', 4000);
  assert.equal(seen(w, lead), friend.charId);
});

test('1802: the leader walks in on two friends who both need him; the second one is fighting him: he stays before them', async (t) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), one = await w.join('One'), two = await w.join('Two');
  killedBefore(w, lead); await quest(w, one); await quest(w, two);
  await w.walk(lead, FAR);
  w.party(lead, one, two);
  strike(w, two);
  await settle(300);
  await w.walk(lead, CELL);
  await steady(w, two, [two], 'their own world', 4000);
  assert.deepEqual([lead, one].map((f) => seen(w, f)), [two.charId, two.charId], 'and the others with them');
});

test('1802: the leader walks in on two friends who each fight him in a world of their own: it is one fight, in the first one\'s world', async (t) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), one = await w.join('One'), two = await w.join('Two'), all = [lead, one, two];
  killedBefore(w, lead); await quest(w, one); await quest(w, two);
  assert.equal(w.server.phaseFacts.set(two.charId, CELL, 'c:91:1', { t: 'dead' }), true); // their stories differ here
  await w.walk(lead, FAR);
  w.party(lead, one, two);
  strike(w, one, two);
  const live = () => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === KEY && v.state === 'live');
  w.blow(one, 50, 'outlaw');
  await until(() => live().length === 1, 'the first one\'s fight');
  w.blow(two, 50, 'outlaw');
  await until(() => live().length === 2, 'and the second one\'s');
  for (const [f, c] of [[one, 80], [two, 15]] as const) {
    const vphase = w.server.world.avatarPhaseKey(f.me, CELL)!;
    w.peer.sendEvent('ActorStatsDynamic', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase, hp: { c, b: 100 } });
    await until(() => w.server.world.variants.get(CELL, KEY, vphase)?.stats?.hp?.c === c, 'his wounds');
  }
  await settle(2200);
  strike(w, one, two);
  await w.walk(lead, CELL);
  await steady(w, one, [one], 'the first one\'s world', 4500);
  assert.deepEqual(all.map((f) => seen(w, f)), all.map(() => one.charId));
  assert.equal(w.server.forks.all().length, 1, 'one fight');
  assert.deepEqual(live().map((v) => v.stats?.hp?.c), [15], 'one enemy, the one who is worse off');
  const k = live()[0]!.phase;
  assert.deepEqual(all.map((f) => w.server.world.avatarPhaseKey(f.me, CELL)), all.map(() => k), 'all three stand in it');
});

test('1802: the leader crosses the cell border back and forth beside the friend\'s fight: the friend\'s world stays still', async (t) => {
  const w = await world(t, 'needed');
  const lead = await w.join('Lead'), friend = await w.join('Friend');
  killedBefore(w, lead); await quest(w, friend);
  await w.walk(lead, '2,0');
  w.party(lead, friend);
  friend.c.inbox.events.length = 0;
  for (const ms of [200, 2600, 200, 2600]) {
    strike(w, friend);
    await settle(200);
    await w.walk(lead, '1,0');
    await steady(w, friend, [friend], 'the leader is near', ms);
    assert.equal(seen(w, lead), friend.charId);
    await w.walk(lead, '2,0');
    await steady(w, friend, [friend], 'the leader is gone', ms);
  }
  assert.deepEqual(eventsOf(friend.c, 'PhaseShift'), [], 'and their page was told of no other');
});

const { victimRefs, scan } = await import(new URL('../tools/scan-quests.mjs', import.meta.url).href) as {
  victimRefs: (placed: Map<string, unknown>, kills: unknown, actors: Set<string>) => unknown; scan: (files: string[]) => { victims: Record<string, Record<string, string>> };
};
test('1802: the table of the victims: placed people whose death writes a stage', () => {
  const placed = new Map<string, unknown>([['c:1:0', { cell: 'hut', id: 'a' }], ['c:2:0', { cell: 'hut', id: 'b' }], ['c:3:0', { id: 'a' }], ['c:4:0', { cell: 'hut', id: 'fork' }]]);
  assert.deepEqual(victimRefs(placed, { a: [{ quest: 'q', index: 5 }], b: [{ reward: 'ring' }], fork: [{ quest: 'q', index: 5 }] }, new Set(['a', 'b'])), { hut: { 'c:1:0': 'a' } });
});
const masters = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(process.env.OMW_MWDATA ?? '/nowhere', f));
test('1802: the same from the retail masters', { skip: masters.every((f) => existsSync(f)) ? false : 'no retail data (OMW_MWDATA)' }, () => {
  const { victims } = scan(masters);
  assert.equal(victims["bensiberib camp, odaishah's yurt"]?.['c:274721:0'], 'odaishah yasalmibaal');
  assert.ok(Object.values(victims).reduce((n, c) => n + Object.keys(c).length, 0) > 400);
});
