// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-106: persisted parties — invite/accept, leave, kick, pass lead, cap of 6, reconnect.

import { unwire } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { Social, PARTY_MAX } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

interface Sent { name: string; body: Record<string, unknown> }

function world(store = new SocialStore(':memory:'), extra: Partial<ConstructorParameters<typeof Social>[0]> = {}) {
  const players = new Map<string, Player>();
  const sent = new Map<string, Sent[]>();
  const journals = new Map<string, Record<string, number>>();
  const add = (acct: string): Player => {
    const box: Sent[] = [];
    sent.set(acct, box);
    const p = {
      id: players.size + 1, name: acct, accountKey: acct, inWorld: true, cellKey: '0,0',
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => void box.push({ name: n, body: unwire(social, b) }) },
    } as unknown as Player;
    players.set(acct, p);
    return p;
  };
  const roster = {
    activeForAccount: (a: string) => players.get(a),
    inWorld: () => [...players.values()].filter((p) => p.inWorld),
    findByName: (n: string) => players.get(n),
  } as unknown as Roster;
  const social = new Social({
    store, roster,
    displayName: (a) => a,
    resolveName: (n) => (players.has(n) ? n : undefined),
    now: () => 1_700_000_000_000,
    journalOf: (p) => journals.get(p.accountKey) ?? {},
    ...extra,
  });
  const lastParty = (a: string) => (sent.get(a) ?? []).filter((e) => e.name === 'PartyState').at(-1)?.body;
  return { store, social, add, players, sent, journals, lastParty, stop: () => social.stop() };
}

/** The server accepted `p`'s cell change out of `from` just now (connection.ts handleCellChange). */
function travelled(p: Player, from: string, at = 1_700_000_000_000): void {
  (p as { prevCellKey?: string }).prevCellKey = from;
  (p as { cellChangedAt?: number }).cellChangedAt = at;
}

function join(w: ReturnType<typeof world>, leader: Player, who: Player): void {
  assert.equal(w.social.partyInvite(leader, who.accountKey), 'ok');
  assert.equal(w.social.partyAccept(who, leader.accountKey), 'ok');
}

test('party: invite + accept forms a party led by the inviter; both see it', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b');
  join(w, a, b);
  assert.equal(w.lastParty('a')?.leader, 'a');
  assert.deepEqual((w.lastParty('b')?.members as { acct: string }[]).map((m) => m.acct), ['a', 'b']);
  assert.equal(w.social.partyAccept(b, 'a'), 'no_request', 'the invite is spent');
  w.stop(); w.store.close();
});

test('party: only the leader invites; a 7th invite is refused', () => {
  const w = world();
  const ps = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => w.add(n));
  for (const p of ps.slice(1, PARTY_MAX)) join(w, ps[0]!, p);
  assert.equal(w.social.partyMembers('a').length, PARTY_MAX);
  assert.equal(w.social.partyInvite(ps[1]!, 'g'), 'not_leader');
  assert.equal(w.social.partyInvite(ps[0]!, 'g'), 'party_full');
  w.stop(); w.store.close();
});

test('party: the leader leaving passes lead to the next member; last two disband', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  join(w, a, b); join(w, a, c);
  assert.equal(w.social.partyLeave('a'), 'ok');
  assert.equal(w.store.partyOf('b')?.leader, 'b');
  assert.equal(w.lastParty('a')?.id, 0, 'the leaver is told they are out');
  assert.equal(w.social.partyLeave('c'), 'ok');
  assert.equal(w.store.partyOf('b'), undefined, 'a party of one is disbanded');
  assert.equal(w.lastParty('b')?.id, 0);
  w.stop(); w.store.close();
});

test('party: kick and pass lead are leader-only', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  join(w, a, b); join(w, a, c);
  assert.equal(w.social.partyKick(b, 'c'), 'not_leader');
  assert.equal(w.social.partyLead(a, 'b'), 'ok');
  assert.equal(w.social.partyKick(a, 'c'), 'not_leader', 'a passed the lead');
  assert.equal(w.social.partyKick(b, 'c'), 'ok');
  assert.deepEqual(w.social.partyMembers('a'), ['a', 'b']);
  w.stop(); w.store.close();
});

test('party: accepting while already partied is refused; blocks refuse invites', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  join(w, a, b);
  assert.equal(w.social.partyInvite(c, 'b'), 'in_party');
  assert.equal(w.social.block(c, 'a'), 'ok');
  assert.equal(w.social.partyInvite(a, 'c'), 'not_online'); // OT3-583: a block is not announced
  w.stop(); w.store.close();
});

test('party: membership survives a reconnect and a restart', () => {
  const store = new SocialStore(':memory:');
  const w = world(store);
  const a = w.add('a'); const b = w.add('b');
  join(w, a, b);
  w.stop();
  const w2 = world(store); // fresh process state, same store
  const b2 = w2.add('b'); w2.add('a');
  w2.social.onJoin(b2);
  assert.equal(w2.lastParty('b')?.leader, 'a');
  assert.equal((w2.lastParty('b')?.members as unknown[]).length, 2);
  w2.stop(); store.close();
});

test('party: handleEvent routes Party* ops and replies', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b');
  assert.equal(w.social.handleEvent(a, 'PartyInvite', new Map([['name', 'b']]) as never), true);
  w.social.handleEvent(b, 'PartyAccept', new Map([['acct', 'a']]) as never);
  assert.deepEqual(w.social.partyMembers('b'), ['a', 'b']);
  w.social.handleEvent(b, 'PartyLeave', undefined);
  assert.equal(w.store.partyOf('a'), undefined);
  w.stop(); w.store.close();
});

// OT3-73: the party finder.
test('party finder: a solo sprout leaving the census office is nudged with LFG players, nearest first', () => {
  const w = world();
  const s = w.add('s'); const far = w.add('far'); const near = w.add('near'); w.add('quiet');
  (far as { cellKey: string }).cellKey = '9,9';
  w.social.handleEvent(far, 'SetLfg', new Map([['state', 'on']]));
  w.social.handleEvent(near, 'SetLfg', new Map([['state', 'on']]));
  const nudges = () => (w.sent.get('s') ?? []).filter((e) => e.name === 'PartyFinder' && e.body.nudge === true);
  w.social.onCellChange(s, 'seyda neen, census and excise office', '0,0');
  assert.equal(nudges().length, 1);
  assert.deepEqual((nudges()[0]!.body.players as { acct: string; near: boolean }[]).map((p) => [p.acct, p.near]),
    [['near', true], ['far', false]], 'quiet is not looking; nearby first');
  w.social.onCellChange(s, '0,0', 'seyda neen'); // an ordinary door: no nudge
  assert.equal(nudges().length, 1);
  // far joins near's party: far stops looking, near still leads with room and stays listed.
  join(w, near, far);
  assert.deepEqual(w.social.partyFinder(s).map((p) => p.acct), ['near']);
  w.social.handleEvent(near, 'SetLfg', new Map([['state', 'off']]));
  assert.deepEqual(w.social.partyFinder(s), []);
  // Partied sprouts are not nudged.
  w.social.onCellChange(far, 'imperial prison ship', '0,0');
  assert.equal((w.sent.get('far') ?? []).filter((e) => e.name === 'PartyFinder' && e.body.nudge === true).length, 0);
  w.stop(); w.store.close();
});

test('group travel: the leader takes the strider; members in the cell are offered to follow at the fare', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c'); const far = w.add('far');
  join(w, a, b); join(w, a, c); join(w, a, far);
  for (const p of [a, b, c]) (p as { cellKey: string }).cellKey = '-2,-9'; // Seyda Neen
  (far as { cellKey: string }).cellKey = '10,10';
  (b as { pose: unknown }).pose = { x: 1, y: 1, z: 1 };
  w.social.partyTravel(b, '-2,-9', 20); // not the leader: nothing
  assert.equal((w.sent.get('c') ?? []).filter((e) => e.name === 'PartyFollowPrompt').length, 0);
  (a as { cellKey: string }).cellKey = '-3,-2'; // landed in Balmora
  (a as { pose: unknown }).pose = { x: -20000, y: -10000, z: 500 };
  travelled(a, '-2,-9');
  w.social.partyTravel(a, '-2,-9', 20);
  const prompt = (who: string) => (w.sent.get(who) ?? []).find((e) => e.name === 'PartyFollowPrompt')?.body;
  assert.deepEqual(prompt('b'), { leaderAcct: 'a', leaderName: 'a', fare: 20 });
  assert.ok(prompt('c'));
  assert.equal(prompt('far'), undefined, 'a member elsewhere is not asked');
  // b follows: sent to the leader's live spot with the fare to pay; the offer is spent.
  assert.equal(w.social.partyFollow(b, 'a'), 'ok');
  assert.deepEqual((w.sent.get('b') ?? []).find((e) => e.name === 'PartyFollowGo')?.body,
    { cellKey: '-3,-2', x: -20000, y: -10000, z: 500, fare: 20 });
  assert.equal(w.social.partyFollow(b, 'a'), 'no_request');
  // c declines: no Go, and a later accept finds nothing.
  w.social.handleEvent(c, 'PartyFollowDecline', new Map([['acct', 'a']]));
  assert.equal(w.social.partyFollow(c, 'a'), 'no_request');
  assert.equal(w.social.partyFollow(far, 'a'), 'no_request');
  w.stop(); w.store.close();
});

test('group travel: the server takes the fare before it sends a follower; one who cannot pay stays (OT3-450)', () => {
  const purse = new Map<string, number>([['b', 50], ['c', 5]]);
  const charged: string[] = [];
  const w = world(new SocialStore(':memory:'), {
    chargeGold: (p, gold, reason) => {
      charged.push(`${p.accountKey}:${gold}:${reason}`);
      const have = purse.get(p.accountKey) ?? 0;
      if (have < gold) return false;
      purse.set(p.accountKey, have - gold);
      return true;
    },
  });
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  join(w, a, b); join(w, a, c);
  for (const p of [b, c]) (p as { cellKey: string }).cellKey = '-2,-9';
  (a as { cellKey: string }).cellKey = '-3,-2';
  (a as { pose: unknown }).pose = { x: -20000, y: -10000, z: 500 };
  travelled(a, '-2,-9');
  w.social.partyTravel(a, '-2,-9', 20);
  assert.equal(w.social.partyFollow(b, 'a'), 'ok');
  assert.equal(purse.get('b'), 30, 'the fare left the server copy');
  assert.deepEqual((w.sent.get('b') ?? []).find((e) => e.name === 'PartyFollowGo')?.body,
    { cellKey: '-3,-2', x: -20000, y: -10000, z: 500, fare: 0, paid: 20 }, 'the client is not asked to pay again');
  assert.equal(w.social.partyFollow(c, 'a'), 'cannot_afford');
  assert.equal(purse.get('c'), 5);
  assert.equal((w.sent.get('c') ?? []).filter((e) => e.name === 'PartyFollowGo').length, 0, 'short of the fare: no teleport');
  assert.deepEqual(charged, ['b:20:party_fare', 'c:20:party_fare']);
  w.stop(); w.store.close();
});

test('summon a friend (OT3-450): off by default; party only; the target pays and lands on the summoner', () => {
  const off = world();
  const o1 = off.add('a'); const o2 = off.add('b'); join(off, o1, o2);
  assert.equal(off.social.summonRequest(o1, 'b'), 'disabled', 'absent rules = off');
  off.stop(); off.store.close();

  let now = 1_700_000_000_000;
  const purse = new Map<string, number>([['b', 100], ['c', 10]]);
  const fighting = new Set<string>();
  const w = world(new SocialStore(':memory:'), {
    now: () => now,
    summon: { enabled: true, fareGold: 50, cooldownMs: 300_000, denyCells: ['Dagoth Ur'] },
    inCombat: (p) => fighting.has(p.accountKey),
    chargeGold: (p, gold) => {
      const have = purse.get(p.accountKey) ?? 0;
      if (have < gold) return false;
      purse.set(p.accountKey, have - gold); return true;
    },
  });
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c'); const s = w.add('stranger');
  join(w, a, b); join(w, a, c);
  (a as { cellKey: string }).cellKey = 'Balmora, Guild of Mages';
  (a as { pose: unknown }).pose = { x: 10, y: 20, z: 30 };
  assert.equal(w.social.summonRequest(a, 'stranger'), 'not_in_party');
  assert.equal(w.social.summonRequest(a, 'a'), 'self');
  fighting.add('b');
  assert.equal(w.social.summonRequest(a, 'b'), 'in_combat', 'the target is fighting');
  fighting.delete('b');
  (a as { cellKey: string }).cellKey = 'Dagoth Ur, Outer Facility';
  assert.equal(w.social.summonRequest(a, 'b'), 'no_teleport');
  (a as { cellKey: string }).cellKey = 'Balmora, Guild of Mages';
  // The TARGET in character creation (a member who started a new character) is never pulled out.
  (b as { inChargen?: boolean }).inChargen = true;
  assert.equal(w.social.summonRequest(a, 'b'), 'not_allowed', 'the target is in chargen');
  (b as { inChargen?: boolean }).inChargen = false;
  const bCell = (b as { cellKey?: string }).cellKey;
  (b as { cellKey?: string }).cellKey = 'Imperial Prison Ship';
  assert.equal(w.social.summonRequest(a, 'b'), 'not_allowed', 'the target stands in a chargen cell');
  (b as { cellKey?: string }).cellKey = bCell;
  assert.equal(w.social.summonRequest(a, 'b'), 'ok');
  // ... and checked again at the answer.
  (b as { inChargen?: boolean }).inChargen = true;
  assert.equal(w.social.partyFollow(b, 'a'), 'not_allowed', 'the target entered chargen before answering');
  (b as { inChargen?: boolean }).inChargen = false;
  now += 300_000;
  assert.equal(w.social.summonRequest(a, 'b'), 'ok');
  const prompt = (w.sent.get('b') ?? []).filter((e) => e.name === 'PartyFollowPrompt').at(-1)?.body;
  assert.deepEqual(prompt, { leaderAcct: 'a', leaderName: 'a', fare: 50, summon: true });
  assert.equal(w.social.summonRequest(a, 'c'), 'cooldown', 'one summon per cooldown');
  // The answer re-checks: the summoner walked into a fight meanwhile.
  fighting.add('a');
  assert.equal(w.social.partyFollow(b, 'a'), 'in_combat');
  assert.equal(purse.get('b'), 100, 'a refused summon costs nothing');
  fighting.delete('a');
  now += 300_000;
  assert.equal(w.social.summonRequest(a, 'b'), 'ok');
  assert.equal(w.social.partyFollow(b, 'a'), 'ok');
  assert.equal(purse.get('b'), 50, 'the summoned member paid the fare');
  assert.deepEqual((w.sent.get('b') ?? []).filter((e) => e.name === 'PartyFollowGo').at(-1)?.body,
    { cellKey: 'Balmora, Guild of Mages', x: 10, y: 20, z: 30, fare: 0, paid: 50 });
  // Too poor: refused, stays.
  now += 300_000;
  assert.equal(w.social.summonRequest(a, 'c'), 'ok');
  assert.equal(w.social.partyFollow(c, 'a'), 'cannot_afford');
  assert.equal((w.sent.get('c') ?? []).filter((e) => e.name === 'PartyFollowGo').length, 0);
  // Over the wire: SummonRequest answers SocialResult.
  now += 300_000;
  w.social.handleEvent(a, 'SummonRequest', new Map([['name', s.name]]));
  assert.deepEqual((w.sent.get('a') ?? []).filter((e) => e.name === 'SocialResult').at(-1)?.body,
    { op: 'SummonRequest', ok: false, detail: 'not_in_party' });
  w.stop(); w.store.close();
});

test('summon and inspect by a party row\'s acct: an OFFLINE member is answered not_online, not no_such_player (OT3-450)', () => {
  const w = world(new SocialStore(':memory:'), {
    summon: { enabled: true, fareGold: 0, cooldownMs: 0, denyCells: [] },
    inspect: 'party',
  });
  const a = w.add('a'); const b = w.add('b');
  join(w, a, b);
  (a as { pose: unknown }).pose = { x: 1, y: 2, z: 3 };
  const bWire = w.social.wireId('b');
  (b as { inWorld: boolean }).inWorld = false; // b logged off; the party row (and its acct) stays
  const last = (op: string) => (w.sent.get('a') ?? []).filter((e) => e.name === 'SocialResult' && e.body.op === op).at(-1)?.body;
  for (const field of ['acct', 'name']) {
    w.social.handleEvent(a, 'SummonRequest', new Map([[field, bWire]]));
    assert.deepEqual(last('SummonRequest'), { op: 'SummonRequest', ok: false, detail: 'not_online' }, `summon by ${field}`);
    w.social.handleEvent(a, 'InspectPlayer', new Map([[field, bWire]]));
    assert.deepEqual(last('InspectPlayer'), { op: 'InspectPlayer', ok: false, detail: 'not_online' }, `inspect by ${field}`);
  }
  // A wire id this world never handed out names no member of the party.
  w.social.handleEvent(a, 'SummonRequest', new Map([['acct', 'p0000000000000000000']]));
  assert.deepEqual(last('SummonRequest'), { op: 'SummonRequest', ok: false, detail: 'not_in_party' });
  w.stop(); w.store.close();
});

test('party phase: lined up on the leader; out-of-phase members get a hint; sync moves everyone (OT3-84)', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  w.journals.set('a', { a1_1_findspymaster: 10 });
  w.journals.set('b', { a1_1_findspymaster: 10 });
  w.journals.set('c', { a1_1_findspymaster: 1, ms_fargothring: 100 });
  join(w, a, b); join(w, a, c);
  const phase = (x: string) => w.lastParty(x)?.phase as { anchor: string; youAnchor: boolean; offBy?: number; quests?: string[] };
  assert.equal(phase('b').anchor, 'a', 'default: the leader');
  assert.equal(phase('a').youAnchor, true);
  assert.equal(phase('b').offBy, 0);
  assert.equal(phase('c').offBy, 2);
  assert.deepEqual(phase('c').quests, ['a1_1_findspymaster', 'ms_fargothring']);
  // OT3-273 client pass: [member's stage, anchor's stage] per listed quest, for the Stories panel.
  assert.deepEqual((phase('c') as { stages?: unknown }).stages, { a1_1_findspymaster: [1, 10], ms_fargothring: [100, 0] });
  assert.equal((phase('b') as { stages?: unknown }).stages, undefined, 'nothing differs: no stages');
  // Only the leader syncs, and only to a member.
  assert.equal(w.social.partySync(b, 'c'), 'not_leader');
  assert.equal(w.social.partySync(a, 'nobody'), 'not_in_party');
  w.social.handleEvent(a, 'PartySync', new Map([['acct', 'c']]));
  for (const x of ['a', 'b', 'c']) assert.equal(phase(x).anchor, 'c', 'everyone moves to c');
  assert.equal(phase('c').offBy, 0);
  assert.equal(phase('a').offBy, 2);
  // Syncing back to self, passing lead, or the anchor leaving all fall back to the leader.
  assert.equal(w.social.partySync(a, 'a'), 'ok');
  assert.equal(phase('b').anchor, 'a');
  w.social.partySync(a, 'c');
  assert.equal(w.social.partyLeave('c'), 'ok');
  assert.equal(phase('b').anchor, 'a');
  w.social.partySync(a, 'b');
  assert.equal(w.social.partyLead(a, 'b'), 'ok');
  assert.equal(phase('a').anchor, 'b');
  w.stop(); w.store.close();
});

// OT3-278 (social audit F1): an offline leader no longer freezes the party.
function timedWorld(graceMs = 120_000) {
  const store = new SocialStore(':memory:');
  let t = 1_700_000_000_000;
  const players = new Map<string, Player>();
  const sent = new Map<string, Sent[]>();
  const add = (acct: string): Player => {
    const box: Sent[] = [];
    sent.set(acct, box);
    const p = {
      id: players.size + 1, name: acct, accountKey: acct, inWorld: true, cellKey: '0,0',
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => void box.push({ name: n, body: unwire(social, b) }) },
    } as unknown as Player;
    players.set(acct, p);
    return p;
  };
  const roster = {
    activeForAccount: (a: string) => players.get(a),
    inWorld: () => [...players.values()].filter((p) => p.inWorld),
    findByName: (n: string) => players.get(n),
  } as unknown as Roster;
  const social = new Social({
    store, roster, displayName: (a) => a, resolveName: (n) => (players.has(n) ? n : undefined), now: () => t,
  }, { requestTtlMs: 1e9, maxOutstandingRequests: 50, inviteTtlMs: 120_000, presenceGraceMs: 15_000, partyLeadGraceMs: graceMs });
  const lines = (a: string) => (sent.get(a) ?? []).filter((e) => e.name === 'ChatMessage').map((e) => String(e.body.text));
  return { store, social, add, players, lines, tick: (ms: number) => { t += ms; }, stop: () => { social.stop(); store.close(); } };
}

test('party: an offline leader hands the lead to the longest-present online member after the grace', () => {
  const w = timedWorld();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c'); const d = w.add('d');
  for (const p of [b, c, d]) { assert.equal(w.social.partyInvite(a, p.accountKey), 'ok'); assert.equal(w.social.partyAccept(p, 'a'), 'ok'); }
  a.inWorld = false; b.inWorld = false; // the leader and the next in line are both gone
  assert.equal(w.social.sweepAwayLeads(), 0, 'first sight starts the clock');
  w.tick(119_000);
  assert.equal(w.social.sweepAwayLeads(), 0, 'inside the grace nothing changes');
  assert.equal(w.store.partyOf('c')?.leader, 'a');
  w.tick(2_000);
  assert.equal(w.social.sweepAwayLeads(), 1);
  assert.equal(w.store.partyOf('c')?.leader, 'c', 'the longest-present ONLINE member leads');
  assert.ok(w.lines('d').some((l) => l.includes('c now leads')), 'members are told');
  const e = w.add('e');
  assert.equal(w.social.partyInvite(c, e.accountKey), 'ok', 'the new leader can invite');
  // The old leader returns: the lead does not snap back.
  a.inWorld = true;
  w.tick(10_000); w.social.sweepAwayLeads();
  assert.equal(w.store.partyOf('a')?.leader, 'c');
  w.stop();
});

// Finding 1112: the one next by join order may not have played for weeks. The party was theirs (lead and world)
// until the grace ran out, then moved again to somebody who is here.
test('party: a leader who leaves for good hands the lead to a member who is here, not to one who is offline', () => {
  const w = timedWorld();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c'); const d = w.add('d');
  for (const p of [b, c, d]) { assert.equal(w.social.partyInvite(a, p.accountKey), 'ok'); assert.equal(w.social.partyAccept(p, 'a'), 'ok'); }
  b.inWorld = false;
  assert.equal(w.social.partyLeave('a'), 'ok');
  assert.equal(w.store.partyOf('c')?.leader, 'c', 'the longest-present member who is online leads at once');
  assert.equal(w.social.phaseAnchorOf(w.store.partyOf('d')!), 'c', 'and the party shares their world');
  assert.deepEqual(w.social.partyMembers('c'), ['b', 'c', 'd'], 'the one away is still in the party');
  assert.equal(w.social.partyInvite(c, w.add('e').accountKey), 'ok', 'and can invite');
  // Nobody here: by join order, as before; whoever comes first gets it after the grace.
  c.inWorld = false; d.inWorld = false;
  assert.equal(w.social.partyLeave('c'), 'ok');
  assert.equal(w.store.partyOf('d')?.leader, 'b');
  w.stop();
});

test('party: a leader back inside the grace keeps the lead; grace 0 never hands over', () => {
  const w = timedWorld();
  const a = w.add('a'); const b = w.add('b');
  assert.equal(w.social.partyInvite(a, 'b'), 'ok'); assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  a.inWorld = false; w.social.sweepAwayLeads();
  w.tick(60_000); a.inWorld = true; w.social.sweepAwayLeads();
  w.tick(60_000); a.inWorld = false; w.social.sweepAwayLeads();
  w.tick(60_000); w.social.sweepAwayLeads();
  assert.equal(w.store.partyOf('b')?.leader, 'a', 'the clock restarts after a return');
  w.stop();
  const z = timedWorld(0);
  const x = z.add('x'); const y = z.add('y');
  z.social.partyInvite(x, 'y'); z.social.partyAccept(y, 'x');
  x.inWorld = false; z.social.sweepAwayLeads(); z.tick(1e9);
  assert.equal(z.social.sweepAwayLeads(), 0);
  z.stop();
});

test('party: an offline synced anchor is cleared after the grace; the anchor survives a restart', () => {
  const w = timedWorld();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  for (const p of [b, c]) { w.social.partyInvite(a, p.accountKey); w.social.partyAccept(p, 'a'); }
  assert.equal(w.social.partySync(a, 'b'), 'ok');
  // Persisted: a second Social over the same store (a restart) sees the same anchor.
  const again = new Social({ store: w.store, roster: { activeForAccount: () => undefined, inWorld: () => [], findByName: () => undefined } as unknown as Roster,
    displayName: (x) => x, resolveName: () => undefined, now: () => 0 });
  assert.equal(again.phaseAnchorOf(w.store.partyOf('a')!), 'b');
  again.stop();
  b.inWorld = false; w.social.sweepAwayLeads(); w.tick(121_000);
  assert.equal(w.social.sweepAwayLeads(), 1);
  assert.equal(w.social.phaseAnchorOf(w.store.partyOf('a')!), 'a');
  assert.ok(w.lines('c').some((l) => l.includes("shares a's world")));
  w.stop();
});

// Finding 2623: the leader stops for the night and the friend a minute later. The next evening the friend is on first by some seconds.
for (const synced of [false, true]) test(`finding 2623: the ${synced ? 'one the party is lined up on' : 'leader'} and then the friend log off, and the friend is back first: the two minutes begin then`, () => {
  const w = timedWorld();
  const a = w.add('a'); const b = w.add('b');
  assert.equal(w.social.partyInvite(a, 'b'), 'ok'); assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  if (synced) assert.equal(w.social.partySync(a, 'b'), 'ok');
  const [first, friend] = synced ? [b, a] : [a, b];
  const world = () => { const p = w.store.partyOf('a')!; return [p.leader, w.social.phaseAnchorOf(p)]; };
  const before = world();
  const pass = (ms: number) => { w.tick(ms); return w.social.sweepAwayLeads(); };
  first.inWorld = false;
  assert.equal(pass(2_000), 0, 'the time begins');
  assert.equal(pass(58_000), 0);
  friend.inWorld = false;
  assert.equal(pass(2_000), 0, 'nobody here');
  friend.inWorld = true;
  assert.equal(pass(20 * 3_600_000), 0, 'the next evening');
  assert.equal(pass(5_000), 0);
  first.inWorld = true;
  assert.equal(pass(2_000), 0);
  assert.deepEqual(world(), before, 'as they left it');
  // Who does not come back is still handed over, two minutes after the friend came.
  first.inWorld = false; pass(2_000);
  friend.inWorld = false; pass(2_000);
  friend.inWorld = true;
  assert.equal(pass(20 * 3_600_000), 0);
  assert.equal(pass(119_000), 0);
  assert.equal(pass(2_000), 1);
  assert.deepEqual(world(), synced ? ['a', 'a'] : ['b', 'b']);
  w.stop();
});

test('finding 2623: a friend whose page comes and goes gets the lead all the same, and a bot of the party is nobody', () => {
  const w = timedWorld();
  const a = w.add('a'); const b = w.add('b');
  assert.equal(w.social.partyInvite(a, 'b'), 'ok'); assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  a.inWorld = false;
  for (let s = 0; s < 150; s += 2) { // here for 20 s, away for 10 s, and so on
    b.inWorld = s % 30 < 20;
    w.social.sweepAwayLeads(); w.tick(2_000);
  }
  assert.equal(w.store.partyOf('b')?.leader, 'b');
  w.stop();
  const z = timedWorld();
  const x = z.add('x'); const y = z.add('y'); const bot = z.add('bot');
  (bot as { bot?: boolean }).bot = true;
  for (const p of [y, bot]) { assert.equal(z.social.partyInvite(x, p.accountKey), 'ok'); assert.equal(z.social.partyAccept(p, 'x'), 'ok'); }
  x.inWorld = false; z.social.sweepAwayLeads();
  y.inWorld = false; z.tick(2_000); z.social.sweepAwayLeads();
  y.inWorld = true; z.tick(20 * 3_600_000);
  assert.equal(z.social.sweepAwayLeads(), 0);
  assert.equal(z.store.partyOf('y')?.leader, 'x');
  z.stop();
});

test('finding 2623: after a restart the leader keeps the time to load, however often the friend comes and goes', () => {
  const w = timedWorld();
  const a = w.add('a'); const b = w.add('b');
  assert.equal(w.social.partyInvite(a, 'b'), 'ok'); assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  a.inWorld = false;
  w.social.expectBack(['a', 'b'], 600_000);
  const pass = (here: boolean, ms: number) => { b.inWorld = here; const n = w.social.sweepAwayLeads(); w.tick(ms); return n; };
  assert.equal(pass(true, 60_000), 0);
  assert.equal(pass(false, 180_000), 0); // longer than the two minutes
  assert.equal(pass(true, 300_000), 0);
  assert.equal(pass(true, 179_000), 0); // 540 s: ten minutes to load, and the two of everybody
  assert.equal(pass(true, 2_000), 0); // 719 s
  assert.equal(pass(true, 0), 1);
  assert.equal(w.store.partyOf('b')?.leader, 'b');
  w.stop();
});

test('party: the looking-for-group flag is persisted', () => {
  const w = timedWorld();
  const a = w.add('a');
  w.social.handleEvent(a, 'SetLfg', new Map([['state', 'on']]));
  assert.equal(w.store.isLfg('a'), true);
  w.social.handleEvent(a, 'SetLfg', new Map([['state', 'off']]));
  assert.equal(w.store.isLfg('a'), false);
  w.stop();
});

test('party invites and friend requests: pair cooldown, sender cap, per-target cap; private refuses requests', () => {
  const w = timedWorld();
  const a = w.add('a'); const t = w.add('t');
  assert.equal(w.social.partyInvite(a, 't'), 'ok');
  assert.equal(w.social.partyInvite(a, 't'), 'too_many_requests', 'the same pair inside the cooldown');
  w.tick(31_000);
  assert.equal(w.social.partyInvite(a, 't'), 'ok', 'after the cooldown');
  // Many strangers at one target: capped at 6 per window.
  const res: string[] = [];
  for (let i = 0; i < 8; i++) res.push(w.social.partyInvite(w.add(`s${i}`), 't'));
  assert.deepEqual(res.filter((r) => r === 'ok').length, 5, 'a counts once, however often they asked (finding 2864); five more strangers get through');
  // One sender at many targets: capped at 10 per window.
  const spammer = w.add('spam'); const out: string[] = [];
  for (let i = 0; i < 12; i++) out.push(w.social.partyInvite(spammer, w.add(`v${i}`).accountKey));
  assert.equal(out.filter((r) => r === 'ok').length, 10);
  w.tick(11 * 60_000);
  assert.equal(w.social.partyInvite(spammer, w.add('late').accountKey), 'ok', 'the window rolls');
  // Friend requests: same gate; private targets refuse them.
  const f = w.add('f');
  assert.equal(w.social.requestFriend(a, 'f'), 'sent');
  assert.equal(w.social.requestFriend(a, 'f'), 'too_many_requests');
  w.store.setPresenceMode('p', 'private'); w.add('p');
  assert.equal(w.social.requestFriend(a, 'p'), 'no_such_player'); // OT3-583: private reads as an unknown name
  assert.equal(w.social.requestFriend(f, 'a'), 'accepted', 'answering a request is never refused');
  w.stop();
});

test('OT3-278: no account key reaches another client; the opaque id round-trips inbound', () => {
  const store = new SocialStore(':memory:');
  const raw: string[] = [];
  const players = new Map<string, Player>();
  const add = (acct: string): Player => {
    const p = { id: players.size + 1, name: acct.toUpperCase(), accountKey: acct, inWorld: true, cellKey: '0,0',
      peer: { sendEvent: (n: string, b: unknown) => void raw.push(n + JSON.stringify(b)) } } as unknown as Player;
    players.set(acct, p); return p;
  };
  const social = new Social({ store, displayName: (a) => a.toUpperCase(), resolveName: (n) => (players.has(n.toLowerCase()) ? n.toLowerCase() : undefined), now: () => 1,
    roster: { activeForAccount: (a: string) => players.get(a), inWorld: () => [...players.values()], findByName: () => undefined } as unknown as Roster });
  const a = add('login-alice'); const b = add('login-bob');
  social.onJoin(a); social.onJoin(b);
  social.requestFriend(a, 'login-bob');
  assert.equal(social.partyInvite(a, 'login-bob'), 'ok');
  // Bob answers with the id he was sent.
  const id = social.wireId('login-alice');
  social.handleEvent(b, 'PartyAccept', new Map([['acct', id]]));
  assert.equal(store.partyOf('login-bob')?.leader, 'login-alice', 'the opaque id resolves back');
  social.pushPartyUpdates(); social.handleEvent(a, 'SetLfg', new Map([['state', 'on']]));
  const wire = raw.join('\n');
  assert.ok(!/"login-(alice|bob)"/.test(wire), 'an account key went on the wire: ' + wire.slice(0, 400));
  social.stop(); store.close();
});

test('OT3-392: a stranger who is not in this world, a friend or LFG-listed cannot be invited', () => {
  const w = world();
  const a = w.add('inva');
  assert.equal(w.social.partyInvite(a, 'nobody-here'), 'not_online');
});

test('OT3-336: a ban message names the appeal path', async () => {
  const { banDetail } = await import('../src/net/connection.js');
  srcMatch(banDetail('this account is banned', 'appeals@example.org'), /appeal.*appeals@example\.org/);
  srcMatch(banDetail('x'), /appeal to the server operators\.$/);
});

test('group travel trusts only a real cell change; a follow obeys the summon rules and explains only the landing (OT3-579)', () => {
  let now = 1_700_000_000_000;
  const fighting = new Set<string>();
  const w = world(new SocialStore(':memory:'), {
    now: () => now,
    inCombat: (p) => fighting.has(p.accountKey),
    summon: { enabled: false, fareGold: 0, cooldownMs: 0, denyCells: ['Dagoth Ur'] },
  });
  const a = w.add('a'); const b = w.add('b');
  join(w, a, b);
  const prompts = () => (w.sent.get('b') ?? []).filter((e) => e.name === 'PartyFollowPrompt').length;
  // The exploit: the leader never left b's cell but claims it did, to pull b to wherever a stands.
  (b as { cellKey: string }).cellKey = '-2,-9';
  (a as { cellKey: string }).cellKey = 'Dagoth Ur, Outer Facility';
  (a as { pose: unknown }).pose = { x: 1, y: 2, z: 3 };
  w.social.partyTravel(a, '-2,-9', 0);
  assert.equal(prompts(), 0, 'no cell change out of -2,-9: no follow offer');
  travelled(a, '-3,-2', now); // a real change, but out of some other cell
  w.social.partyTravel(a, '-2,-9', 0);
  assert.equal(prompts(), 0, 'the change was not out of the named cell');
  travelled(a, '-2,-9', now - 60_000); // out of b's cell, but long ago
  w.social.partyTravel(a, '-2,-9', 0);
  assert.equal(prompts(), 0, 'a stale cell change does not explain a travel');
  // A real travel into a cell that refuses arrivals: offered, but the follow is refused.
  travelled(a, '-2,-9', now);
  w.social.partyTravel(a, '-2,-9', 0);
  assert.equal(prompts(), 1);
  assert.equal(w.social.partyFollow(b, 'a'), 'no_teleport', 'the destination denies arrivals');
  // Into an ordinary cell, but the follower is fighting: refused (it ran only for summons before).
  (a as { cellKey: string }).cellKey = '-3,-2';
  travelled(a, '-2,-9', now);
  w.social.partyTravel(a, '-2,-9', 0);
  fighting.add('b');
  assert.equal(w.social.partyFollow(b, 'a'), 'in_combat');
  fighting.delete('b');
  w.social.partyTravel(a, '-2,-9', 0);
  (b as { inChargen?: boolean }).inChargen = true;
  assert.equal(w.social.partyFollow(b, 'a'), 'not_allowed', 'chargen is never left by a follow');
  (b as { inChargen?: boolean }).inChargen = false;
  w.social.partyTravel(a, '-2,-9', 0);
  assert.equal(w.social.partyFollow(b, 'a'), 'ok');
  assert.equal((b as { lastDoorAt?: number }).lastDoorAt, undefined, 'no blanket jump explanation');
  assert.deepEqual({ ...(b as { serverMove?: Record<string, unknown> }).serverMove, at: 0 },
    { cellKey: '-3,-2', x: 1, y: 2, z: 3, at: 0 }, 'only the landing on the leader is explained');
  now += 1;
  w.stop(); w.store.close();
});

test('group travel: a PartyTravel sent a frame before its cell change is honoured by that change, and only by it (OT3-667)', () => {
  let now = 1_700_000_000_000;
  const w = world(new SocialStore(':memory:'), { now: () => now });
  const a = w.add('a'); const b = w.add('b');
  join(w, a, b);
  const prompts = () => (w.sent.get('b') ?? []).filter((e) => e.name === 'PartyFollowPrompt');
  const put = (p: Player, cellKey: string) => { (p as { cellKey: string }).cellKey = cellKey; };
  // What connection.ts handleCellChange does on an accepted change, then tells social.
  const changeCell = (p: Player, to: string) => {
    const from = p.cellKey!;
    travelled(p, from, now); put(p, to);
    w.social.onCellChange(p, from, to);
  };
  put(a, '-2,-9'); put(b, '-2,-9');
  // The engine's order (the Travel window): the claim while the server still has the leader in
  // the departure cell, then the cell change a frame later.
  w.social.partyTravel(a, '-2,-9', 15);
  assert.equal(prompts().length, 0, 'the claim alone offers nothing');
  now += 110;
  changeCell(a, '-3,-3');
  assert.equal(prompts().length, 1, 'the accepted change out of the named cell makes the offer');
  assert.equal(prompts()[0]!.body.fare, 15);
  changeCell(a, '-3,-2');
  assert.equal(prompts().length, 1, 'one claim, one offer');
  // OT3-579 holds. A claim the leader never follows with a cell change offers nothing...
  now += 60_000; // (each case below starts long after the last real change out of -2,-9)
  put(a, '-2,-9');
  w.social.partyTravel(a, '-2,-9', 0);
  assert.equal(prompts().length, 1);
  // ...nor does one followed too late...
  now += 60_000;
  changeCell(a, '-3,-3');
  assert.equal(prompts().length, 1, 'a stale claim is not an offer');
  // ...nor one naming a cell the leader does not stand in (the member's cell, from afar)...
  now += 60_000;
  put(a, '5,5');
  w.social.partyTravel(a, '-2,-9', 0);
  changeCell(a, '5,6');
  assert.equal(prompts().length, 1, 'the claim named a cell the leader was not in');
  // ...nor one whose change is out of some other cell...
  now += 60_000;
  put(a, '-2,-9');
  w.social.partyTravel(a, '-2,-9', 0);
  put(a, '-2,-8'); // (moved without the claim's cell change being told to social)
  changeCell(a, '-2,-7');
  assert.equal(prompts().length, 1, 'the change was not out of the named cell');
  // ...nor one from a leader who is no longer the leader when the change lands.
  now += 60_000;
  put(a, '-2,-9');
  w.social.partyTravel(a, '-2,-9', 0);
  assert.equal(w.social.partyLead(a, 'b'), 'ok');
  changeCell(a, '-3,-3');
  assert.equal(prompts().length, 1, 'only the leader offers');
  w.stop(); w.store.close();
});

test('2400: a PartyTravel that waited behind a full outbox still brings the card, after the move and after a rejoin', () => {
  let now = 1_700_000_000_000;
  const w = world(new SocialStore(':memory:'), { now: () => now });
  const a = w.add('a'); const b = w.add('b');
  join(w, a, b);
  const prompts = () => (w.sent.get('b') ?? []).filter((e) => e.name === 'PartyFollowPrompt').length;
  const go = (from: string, to: string) => { travelled(a, from, now); (a as { cellKey: string }).cellKey = to; w.social.onCellChange(a, from, to); };
  (b as { cellKey: string }).cellKey = '-2,-9';
  go('-2,-9', '-3,-3');
  now += 28_500; // 600 events, 30 at once and then 20 a second
  w.social.partyTravel(a, '-2,-9', 15);
  assert.equal(prompts(), 1);
  now += 60_000;
  w.social.partyTravel(a, '-2,-9', 15);
  assert.equal(prompts(), 1, 'a minute later it is no trip');
  go('-2,-9', '-3,-3');
  now += 10_000;
  Object.assign(a, { cellChangedAt: undefined, prevCellKey: undefined, joinedWorldAt: now }); // the line died, a new session
  now += 28_500;
  w.social.partyTravel(a, '-2,-9', 15);
  assert.equal(prompts(), 2);
  w.stop(); w.store.close();
});
