// OT3-278 (wire F10): the client->server messages no test sent over the wire, each routed from a
// real connection to its handler, with one accepted and one refused (or no-effect) case.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { startServer } from '../src/server';
import { Downed, type DownedRules } from '../src/core/downed';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

type R = { op: string; ok: boolean; detail: string };
const result = async (c: TestClient, op: string): Promise<R> =>
  (await c.waitEvent('SocialResult', (v) => (v as R).op === op)).value as R;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('social and party messages, over the wire', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const mk = async (n: string) => {
    const c = await TestClient.connect(server.port); t.after(() => c.close());
    const { playerId } = await c.joinAsNew(n);
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, acct: server.roster.get(playerId)!.accountKey };
  };
  const a = await mk('Alda'); const b = await mk('Brem'); const s = await mk('Stray');

  // InviteSend: refused to a stranger, accepted to a friend.
  a.c.sendEvent('InviteSend', { acct: b.acct });
  assert.deepEqual(await result(a.c, 'InviteSend'), { op: 'InviteSend', ok: false, detail: 'not_friends' });
  a.c.sendEvent('FriendRequest', { name: 'Brem' });
  await result(a.c, 'FriendRequest');
  b.c.sendEvent('FriendAccept', { name: 'Alda' });
  assert.equal((await result(b.c, 'FriendAccept')).ok, true);
  a.c.sendEvent('InviteSend', { acct: b.acct });
  assert.equal((await result(a.c, 'InviteSend')).ok, true);

  // FriendRemove: removes the friendship (the invite above is no longer possible); removing a
  // stranger changes nothing.
  a.c.sendEvent('FriendRemove', { acct: s.acct });
  assert.equal((await result(a.c, 'FriendRemove')).ok, true);
  a.c.sendEvent('InviteSend', { acct: b.acct });
  assert.equal((await result(a.c, 'InviteSend')).ok, true, 'a stranger removed: still friends with Brem');
  a.c.sendEvent('FriendRemove', { acct: b.acct });
  await result(a.c, 'FriendRemove');
  a.c.sendEvent('InviteSend', { acct: b.acct });
  assert.equal((await result(a.c, 'InviteSend')).detail, 'not_friends');

  // LfgQuery: answered with the finder; a player who is not looking is not listed, one who is, is.
  b.c.sendEvent('SetLfg', { state: 'on' });
  await result(b.c, 'SetLfg');
  a.c.sendEvent('LfgQuery', {});
  const finder = (await a.c.waitEvent('PartyFinder')).value as { lfg: boolean; players?: unknown };
  assert.equal(finder.lfg, false, 'the asker is not looking');
  srcMatch(JSON.stringify(finder.players ?? []), /Brem/);
  srcNoMatch(JSON.stringify(finder.players ?? []), /Stray/);

  // PartyDecline: the invite is spent (a later accept finds none).
  a.c.sendEvent('PartyInvite', { acct: s.acct });
  assert.equal((await result(a.c, 'PartyInvite')).ok, true);
  s.c.sendEvent('PartyDecline', { acct: a.acct });
  assert.equal((await result(s.c, 'PartyDecline')).ok, true);
  s.c.sendEvent('PartyAccept', { acct: a.acct });
  assert.equal((await result(s.c, 'PartyAccept')).detail, 'no_request');

  // A party of Alda (leader) and Brem.
  a.c.sendEvent('PartyInvite', { acct: b.acct });
  await result(a.c, 'PartyInvite');
  b.c.sendEvent('PartyAccept', { acct: a.acct });
  assert.equal((await result(b.c, 'PartyAccept')).ok, true);

  // PartyKick / PartyLead: only the leader.
  b.c.sendEvent('PartyKick', { acct: a.acct });
  assert.equal((await result(b.c, 'PartyKick')).detail, 'not_leader');
  b.c.sendEvent('PartyLead', { acct: b.acct });
  assert.equal((await result(b.c, 'PartyLead')).detail, 'not_leader');
  a.c.sendEvent('PartyLead', { acct: b.acct });
  assert.equal((await result(a.c, 'PartyLead')).ok, true);

  // PartyTravel (now Brem leads): a member's claim prompts nobody; the leader's prompts Alda.
  a.c.sendEvent('PartyTravel', { state: '0,0', value: 10 });
  await sleep(150);
  assert.equal(b.c.inbox.events.filter((e) => e.name === 'PartyFollowPrompt').length, 0);
  // OT3-579: and only after the server saw the leader leave that cell (here, to the next one).
  b.c.sendEvent('PartyTravel', { state: '0,0', value: 10 });
  await sleep(150);
  assert.equal(a.c.inbox.events.filter((e) => e.name === 'PartyFollowPrompt').length, 0, 'Brem never left 0,0');
  // OT3-667: the engine's travel sends the claim a frame BEFORE its cell change (as above); the
  // accepted change out of the named cell is what makes the offer. (The other order, the change
  // and then the claim, is the free trip below.)
  b.c.sendCellChange('1,0', 8300, 100, 0);
  await b.c.waitUntil(() => server.roster.activeForAccount(b.acct)?.cellKey === '1,0', 'Brem in 1,0');
  const prompt = (await a.c.waitEvent('PartyFollowPrompt')).value as { leaderAcct: string; leaderName: string; fare: number };
  // integration (social): another player's account key never rides the wire; the prompt names the
  // leader by the opaque per-process id (social.ts wireId), which inbound `acct` fields accept.
  assert.deepEqual([prompt.leaderName, prompt.fare], ['Brem', 10]);
  srcMatch(prompt.leaderAcct, /^p[0-9a-f]{20}$/);
  assert.notEqual(prompt.leaderAcct, b.acct);

  // PartyFollow: a follow nobody offered is refused; the offered one is answered with the destination.
  s.c.sendEvent('PartyFollow', { acct: b.acct });
  assert.equal((await result(s.c, 'PartyFollow')).detail, 'no_request');
  // OT3-450: the server takes the fare; a fresh character has no gold, so it is refused and stays.
  a.c.sendEvent('PartyFollow', { acct: b.acct });
  assert.equal((await result(a.c, 'PartyFollow')).detail, 'cannot_afford');
  b.c.sendEvent('PartyTravel', { state: '0,0', value: 0 }); // a free trip (a Mages Guild guide paid elsewhere)
  await a.c.waitEvent('PartyFollowPrompt');
  a.c.sendEvent('PartyFollow', { acct: b.acct });
  await a.c.waitEvent('PartyFollowGo');

  // PartyKick by the new leader.
  b.c.sendEvent('PartyKick', { acct: a.acct });
  assert.equal((await result(b.c, 'PartyKick')).ok, true);
});

test('ReviveStart over the wire is refused for a player who is not downed', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { rules: { downed: true }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  const b = await TestClient.connect(server.port); t.after(() => b.close());
  await a.joinAsNew('Healer');
  const { playerId } = await b.joinAsNew('Fine');
  a.sendEvent('ReviveStart', { id: playerId });
  const r = (await a.waitEvent('ReviveResult')).value as { ok: boolean; reason: string };
  assert.deepEqual([r.ok, r.reason], [false, 'not_downed']);
});

test('ReviveStart in its wire shape (an LSER table) starts the hold on a downed player', () => {
  const RULES: DownedRules = { whenAlone: false, reviveBy: 'anyone', holdMs: 5000, range: 150,
    bleedMs: [45_000], windowMs: 60_000, hpFraction: 0.25, protectMs: 3000 };
  const mk = (id: number): Player => ({ id, name: `P${id}`, charId: `c${id}`, accountKey: `a${id}`, inWorld: true, cellKey: '0,0',
    pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 } } as unknown as Player);
  const players = new Map([[1, mk(1)], [2, mk(2)]]);
  const sent: { to: number; name: string }[] = [];
  const d = new Downed(RULES, {
    now: () => 1_000_000, setTimer: () => 1, clearTimer: () => {}, byId: (id) => players.get(id), humans: () => [...players.values()],
    partyOf: () => [], isBusy: () => false, send: (p, name) => void sent.push({ to: p.id, name }), chat: () => {}, respawn: () => {}, maxHealth: () => 80,
  });
  assert.equal(d.onDeath(players.get(1)!), 'down');
  d.handleEvent(players.get(2)!, 'ReviveStart', new Map([['id', 1]]));
  assert.ok(sent.some((e) => e.name === 'ReviveState'), 'the hold started');
  assert.ok(!sent.some((e) => e.name === 'ReviveResult'), 'not refused');
});
