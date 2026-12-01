// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-650 (OT3-424): fellowships, the persistent friend group: create, invite, accept, leave,
// kick, pass the lead, disband; a roster with online state; one chat channel with scrollback;
// all of it stored in the social store, so a fellowship of eight keeps its roster and its
// channel across a restart.

import { unwire, TestClient, tmpDataDir } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Social, FELLOWSHIP_MAX, fellowshipName, socialTuning } from '../src/core/social';
import { SocialStore, fellowshipScope } from '../src/core/socialstore';
import { startServer } from '../src/server';
import { tmpDir } from './tmpdirs';
import type { Player, Roster } from '../src/core/players';

interface Sent { name: string; body: Record<string, unknown> }
type FState = { id: number; name: string; leader: string; youLead: boolean;
  members: { acct: string; name: string; online: boolean; leader?: true }[];
  invites: { id: number; name: string; fromAcct: string; fromName: string }[] };

function world(store = new SocialStore(':memory:'), extra: Partial<ConstructorParameters<typeof Social>[0]> = {},
  tuning?: ConstructorParameters<typeof Social>[1]) {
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
    activeForAccount: (a: string) => { const p = players.get(a); return p?.inWorld ? p : undefined; },
    inWorld: () => [...players.values()].filter((p) => p.inWorld),
    findByName: (n: string) => players.get(n),
  } as unknown as Roster;
  const social = new Social({
    store, roster,
    displayName: (a) => a,
    resolveName: (n) => (players.has(n) ? n : undefined),
    now: () => 1_700_000_000_000,
    ...extra,
  }, tuning);
  const last = (a: string) => (sent.get(a) ?? []).filter((e) => e.name === 'FellowshipState').at(-1)?.body as FState | undefined;
  const ev = (p: Player, name: string, body: Record<string, unknown> = {}) =>
    social.handleEvent(p, name, new Map(Object.entries(body)) as never);
  const result = (a: string, op: string) => (sent.get(a) ?? []).filter((e) => e.name === 'SocialResult' && e.body['op'] === op).at(-1)?.body;
  return { store, social, add, players, sent, last, ev, result, stop: () => social.stop() };
}

function form(w: ReturnType<typeof world>, leader: Player, name: string, ...rest: Player[]): number {
  assert.equal(w.social.fellowshipCreate(leader, name), 'ok');
  const id = w.store.fellowshipOf(leader.accountKey)!.id;
  for (const p of rest) {
    assert.equal(w.social.fellowshipInvite(leader, p.accountKey), 'ok');
    assert.equal(w.social.fellowshipAccept(p, id), 'ok');
  }
  return id;
}

test('fellowship names: 3-24 letters, digits, spaces, apostrophes, hyphens; tidied', () => {
  assert.equal(fellowshipName('  The   Red  Mountain '), 'The Red Mountain');
  assert.equal(fellowshipName("Nerevar's Own"), "Nerevar's Own");
  assert.equal(fellowshipName('ab'), undefined);
  assert.equal(fellowshipName('x'.repeat(25)), undefined);
  assert.equal(fellowshipName('-dash first'), undefined);
  assert.equal(fellowshipName('evil<script>'), undefined);
  assert.equal(fellowshipName('two\nlines'), 'two lines');
});

test('fellowship: create, invite by event, accept by id; both rosters show the members and the leader', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b');
  assert.equal(w.ev(a, 'FellowshipCreate', { name: 'Ashlanders' }), true);
  assert.equal(w.result('a', 'FellowshipCreate')?.['ok'], true);
  const id = w.last('a')!.id;
  assert.ok(id > 0);
  assert.equal(w.last('a')!.name, 'Ashlanders');
  assert.equal(w.last('a')!.youLead, true);
  w.ev(a, 'FellowshipInvite', { name: 'b' });
  assert.equal(w.result('a', 'FellowshipInvite')?.['ok'], true);
  const got = (w.sent.get('b') ?? []).find((e) => e.name === 'FellowshipInviteReceived')?.body;
  assert.equal(got?.['id'], id);
  assert.equal(got?.['name'], 'Ashlanders');
  assert.equal(w.last('b')!.invites[0]?.id, id, 'the pending invite rides the snapshot too');
  w.ev(b, 'FellowshipAccept', { id: String(id) }); // player.lua sends the id as a string
  assert.equal(w.result('b', 'FellowshipAccept')?.['ok'], true);
  for (const who of ['a', 'b']) {
    const s = w.last(who)!;
    assert.equal(s.id, id);
    assert.deepEqual(s.members.map((m) => m.acct), ['a', 'b']);
    assert.deepEqual(s.members.map((m) => m.online), [true, true]);
    assert.equal(s.members[0]!.leader, true);
    assert.equal(s.leader, 'a');
  }
  assert.equal(w.last('b')!.youLead, false);
  assert.equal(w.last('b')!.invites.length, 0, 'the invite is spent');
  assert.equal(w.social.fellowshipAccept(b, id), 'no_request');
  w.stop(); w.store.close();
});

test('fellowship: names are unique without regard to case; bad and filtered names are refused', () => {
  const w = world(undefined, { nameFilter: (t) => t.replace(/badword/gi, (m) => '*'.repeat(m.length)) });
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  assert.equal(w.social.fellowshipCreate(a, 'Red Mountain'), 'ok');
  assert.equal(w.social.fellowshipCreate(b, 'red mountain'), 'name_taken');
  assert.equal(w.social.fellowshipCreate(b, 'x'), 'bad_name');
  assert.equal(w.social.fellowshipCreate(b, 'The Badword Band'), 'bad_name');
  assert.equal(w.social.fellowshipCreate(a, 'Second One'), 'in_fellowship', 'one fellowship per account');
  assert.equal(w.social.fellowshipCreate(c, 'Blue Mountain'), 'ok');
  w.stop(); w.store.close();
});

test('fellowship: only the leader invites, kicks, passes the lead and disbands; the cap holds', () => {
  // The invite spam limits (10 per sender per 10 min) apply; lifted here to fill the roster at once.
  const w = world(undefined, {}, { ...socialTuning, senderCap: 1000, targetCap: 1000 });
  const ps = Array.from({ length: FELLOWSHIP_MAX + 1 }, (_, i) => w.add(`p${i}`));
  const [lead, second] = [ps[0]!, ps[1]!];
  const id = form(w, lead, 'The Band', ...ps.slice(1, FELLOWSHIP_MAX));
  assert.equal(w.store.fellowshipMembers(id).length, FELLOWSHIP_MAX);
  assert.equal(w.social.fellowshipInvite(second, ps[FELLOWSHIP_MAX]!.accountKey), 'not_leader');
  assert.equal(w.social.fellowshipInvite(lead, ps[FELLOWSHIP_MAX]!.accountKey), 'fellowship_full');
  assert.equal(w.social.fellowshipKick(second, ps[2]!.accountKey), 'not_leader');
  assert.equal(w.social.fellowshipDisband(second), 'not_leader');
  assert.equal(w.social.fellowshipKick(lead, ps[2]!.accountKey), 'ok');
  assert.equal(w.last('p2')!.id, 0, 'the kicked member is told they are out');
  assert.equal(w.social.fellowshipLead(lead, second.accountKey), 'ok');
  assert.equal(w.last('p0')!.youLead, false);
  assert.equal(w.last('p1')!.youLead, true);
  assert.equal(w.social.fellowshipDisband(second), 'ok');
  assert.equal(w.store.fellowshipById(id), undefined);
  for (const p of ps.slice(0, 5)) assert.equal(w.last(p.accountKey)?.id ?? 0, 0, `${p.accountKey} sees it gone`);
  w.stop(); w.store.close();
});

test('fellowship: the leader leaving passes the lead by join order; the last one out closes it', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  const id = form(w, a, 'Three of Us', b, c);
  assert.equal(w.social.fellowshipLeave('a'), 'ok');
  assert.equal(w.store.fellowshipById(id)?.leader, 'b');
  assert.equal(w.last('a')!.id, 0);
  assert.equal(w.social.fellowshipLeave('b'), 'ok');
  assert.equal(w.social.fellowshipLeave('c'), 'ok');
  assert.equal(w.store.fellowshipById(id), undefined, 'empty: closed');
  assert.equal(w.social.fellowshipLeave('c'), 'not_in_fellowship');
  w.stop(); w.store.close();
});

test('fellowship: blocks refuse an invite as not_online; a stranger elsewhere cannot be asked, an offline friend can', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); w.add('d');
  w.social.fellowshipCreate(a, 'Guarded');
  w.store.addBlock('b', 'a', 1);
  assert.equal(w.social.fellowshipInvite(a, 'b'), 'not_online', 'a block reads as not online');
  // 'f' is a friend who is offline: the invite waits for them.
  w.store.addFriend('a', 'f', 1);
  assert.equal(w.social.fellowshipInvite(a, 'f'), 'ok');
  assert.equal(w.store.fellowshipInvitesFor('f', 1_700_000_000_000).length, 1);
  // 's' is a stranger who is not here.
  assert.equal(w.social.fellowshipInvite(a, 's'), 'not_online');
  // An invite from someone who blocked you since is gone.
  w.social.fellowshipInvite(a, 'd');
  w.store.addBlock('a', 'd', 1);
  const d = w.players.get('d')!;
  assert.equal(w.social.fellowshipAccept(d, w.store.fellowshipOf('a')!.id), 'no_request');
  void b;
  w.stop(); w.store.close();
});

test('fellowship: a mate going offline and coming back re-sends the roster with the right online state', () => {
  const store = new SocialStore(':memory:');
  const w = world(store);
  const a = w.add('a'); const b = w.add('b');
  form(w, a, 'Night Owls', b);
  (b as { inWorld: boolean }).inWorld = false;
  w.social.sendFellowshipState('a');
  assert.deepEqual(w.last('a')!.members.map((m) => [m.acct, m.online]), [['a', true], ['b', false]]);
  (b as { inWorld: boolean }).inWorld = true;
  w.social.onJoin(b);
  assert.deepEqual(w.last('a')!.members.map((m) => [m.acct, m.online]), [['a', true], ['b', true]], 'a join pushes the mates');
  w.stop(); store.close();
});

test('fellowship: a fellowship of eight keeps its roster, leader and scrollback across a store reopen (restart)', () => {
  const dir = tmpDir('omw-fellowship-');
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  {
    const w = world(new SocialStore(dir));
    const ps = names.map((n) => w.add(n));
    const id = form(w, ps[0]!, 'Eight Strong', ...ps.slice(1));
    w.store.appendChat({ ts: 1, channel: 'fellowship', scope: fellowshipScope(id), acct: 'b', name: 'b', text: 'see you tomorrow' }, 200);
    w.stop(); w.store.close();
  }
  const w = world(new SocialStore(dir));
  const a = w.add('a');
  w.social.onJoin(a);
  const s = w.last('a')!;
  assert.equal(s.name, 'Eight Strong');
  assert.equal(s.leader, 'a');
  assert.equal(s.members.length, 8);
  for (let i = 0; i < names.length; i++) assert.equal(s.members[i]!.acct, names[i]);
  assert.deepEqual(s.members.filter((m) => m.online).map((m) => m.acct), ['a'], 'the rest are offline');
  const lines = w.store.recentChat(fellowshipScope(s.id), 10);
  assert.equal(lines.length, 1, 'the boot-time history cleanup leaves the fellowship scope alone');
  assert.equal(lines[0]!.text, 'see you tomorrow');
  w.stop(); w.store.close();
});

test('fellowship: disbanding removes the channel scrollback and the pending invites', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); w.add('c');
  const id = form(w, a, 'Short Lived', b);
  w.social.fellowshipInvite(a, 'c');
  w.store.appendChat({ ts: 1, channel: 'fellowship', scope: fellowshipScope(id), acct: 'a', name: 'a', text: 'hello' }, 200);
  assert.equal(w.social.fellowshipDisband(a), 'ok');
  assert.equal(w.store.recentChat(fellowshipScope(id), 10).length, 0);
  assert.equal(w.store.fellowshipInvitesFor('c', 1_700_000_000_000).length, 0);
  w.stop(); w.store.close();
});

// --------------------------------------------------------------- over the wire, real server

const said = (c: TestClient, text: string) =>
  c.inbox.events.filter((e) => e.name === 'ChatMessage' && (e.value as { text?: string }).text === text);

test('wire: fellowship chat reaches the members only and is replayed to a member after a restart', async (t) => {
  const dataDir = tmpDataDir();
  const boot = () => startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 } } });
  let server = await boot();
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Alice');
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Bobby');
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Carol');
  for (const x of [a, b, c]) { await x.waitEvent('PlayerList'); x.sendCellChange('0,0', 0, 0, 0); }

  a.sendEvent('FellowshipCreate', { name: 'Tea Drinkers' });
  const made = (await a.waitEvent('FellowshipState', (v) => (v as FState).id > 0)).value as FState;
  a.sendEvent('FellowshipInvite', { name: 'Bobby' });
  const inv = (await b.waitEvent('FellowshipInviteReceived')).value as { id: number; name: string };
  assert.equal(inv.id, made.id);
  assert.equal(inv.name, 'Tea Drinkers');
  b.sendEvent('FellowshipAccept', { id: inv.id });
  await a.waitEvent('FellowshipState', (v) => ((v as FState).members ?? []).length === 2);

  b.sendEvent('ChatSend', { text: 'kettle is on', channel: 'fellowship' });
  const heard = (await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'kettle is on')).value as { channel: string; from: string };
  assert.equal(heard.channel, 'fellowship');
  assert.equal(heard.from, 'Bobby');
  // Carol is not a member; she is told nothing and hears nothing.
  c.sendEvent('ChatSend', { text: 'can I join', channel: 'fellowship' });
  await c.waitEvent('ChatMessage', (v) => /not in a fellowship/i.test((v as { text?: string }).text ?? ''));
  await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'kettle is on'); // b's echo
  assert.equal(said(c, 'kettle is on').length, 0, 'a non-member never hears the fellowship');
  assert.equal(said(a, 'can I join').length, 0);

  a.close(); b.close(); c.close();
  await server.close();
  server = await boot();
  const a2 = await TestClient.connect(server.port);
  await a2.joinExisting('Alice');
  const back = (await a2.waitEvent('FellowshipState', (v) => (v as FState).id > 0)).value as FState;
  assert.equal(back.name, 'Tea Drinkers');
  assert.equal(back.members.length, 2);
  assert.equal(back.youLead, true);
  const replay = (await a2.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'kettle is on')).value as { channel: string };
  assert.equal(replay.channel, 'fellowship', 'the channel is replayed to its member after the restart');
  a2.close();
});
