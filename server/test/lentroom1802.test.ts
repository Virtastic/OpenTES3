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
    let now = 1_000_000, busy = '', looks = '', talks = '', hut = 'hut';
    const wants = new Set(['b']);
    const mk = (acct: string, id: number): Player => ({ id, name: acct, accountKey: acct, charId: `char-${acct}`, inWorld: true, cellKey: 'hut' }) as unknown as Player;
    const ps = [mk('a', 1), mk('b', 2), mk('c', 3)], party = { id: 1, leader: 'a', members: ['a', 'b', 'c'] };
    const pp = new PartyPhase({ players: () => ps, partyOf: () => party, anchorOf: () => 'a', online: (x) => ps.find((p) => p.accountKey === x), viewAs: () => undefined, now: () => now,
      ...(on ? { needsHere: (p: Player) => (wants.has(p.accountKey) && p.cellKey === hut ? 2 : 0), settled: (p: Player) => p.accountKey !== busy, searching: (p: Player) => p.accountKey === looks, talking: (p: Player) => p.accountKey === talks } : {}) });
    const look = (ms = 0): string => { now += ms; pp.refresh(); return ps.map((p) => pp.worldOf(p, p.cellKey!)!.slice(5)).join(''); };
    return { ps, wants, look, busy: (x: string) => { busy = x; }, looks: (x: string) => { looks = x; }, talks: (x: string) => { talks = x; }, here: (x: string) => { hut = x; } };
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

const { victimRefs, scan } = await import(new URL('../tools/scan-quests.mjs', import.meta.url).href) as {
  victimRefs: (placed: Map<string, unknown>, kills: unknown, actors: Set<string>) => unknown; scan: (files: string[]) => { victims: Record<string, Record<string, string>> };
};
test('1802: the table of the victims: placed people whose death writes a stage; also from the retail masters', () => {
  const placed = new Map<string, unknown>([['c:1:0', { cell: 'hut', id: 'a' }], ['c:2:0', { cell: 'hut', id: 'b' }], ['c:3:0', { id: 'a' }], ['c:4:0', { cell: 'hut', id: 'fork' }]]);
  assert.deepEqual(victimRefs(placed, { a: [{ quest: 'q', index: 5 }], b: [{ reward: 'ring' }], fork: [{ quest: 'q', index: 5 }] }, new Set(['a', 'b'])), { hut: { 'c:1:0': 'a' } });
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(process.env.OMW_MWDATA ?? '/nowhere', f));
  if (!files.every((f) => existsSync(f))) return;
  const { victims } = scan(files);
  assert.equal(victims["bensiberib camp, odaishah's yurt"]?.['c:274721:0'], 'odaishah yasalmibaal');
  assert.ok(Object.values(victims).reduce((n, c) => n + Object.keys(c).length, 0) > 400);
});
