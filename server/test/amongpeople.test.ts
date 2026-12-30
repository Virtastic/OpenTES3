// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// docs/PEOPLE-AMONG-PEOPLE.md: to say no, and to be left alone (OT3-1063 findings 2839, 2862, 2863, 2864, 2865).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { unwire } from './helpers';
import { PvpConsent } from '../src/core/pvp-consent';
import { Social } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import { Trades, type Item } from '../src/core/trade';
import { STRINGS } from '../src/l10n';
import { handleChatSend, hasWritten, type ChatContext } from '../src/core/chat';
import type { Player, Roster } from '../src/core/players';

type Sent = { name: string; body: Record<string, unknown> };

function world(extra: Partial<ConstructorParameters<typeof Social>[0]> = {}) {
  const store = new SocialStore(':memory:');
  const players = new Map<string, Player>(), sent = new Map<string, Sent[]>();
  let now = 1_700_000_000_000;
  const add = (acct: string, cellKey = '0,0'): Player => {
    const box: Sent[] = [];
    const p = { id: players.size + 1, name: acct, accountKey: acct, charId: acct, inWorld: true, cellKey, pose: { x: 10, y: 20, z: 30 },
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => void box.push({ name: n, body: unwire(social, b) }) } } as unknown as Player;
    players.set(acct, p); sent.set(acct, box);
    return p;
  };
  const roster = { activeForAccount: (a: string) => players.get(a), inWorld: () => [...players.values()].filter((p) => p.inWorld),
    findByName: (n: string) => players.get(n) } as unknown as Roster;
  const social = new Social({ store, roster, displayName: (a) => a, resolveName: (n) => (players.has(n) ? n : undefined), now: () => now, ...extra });
  const ev = (p: Player, name: string, body: Record<string, string>) => social.handleEvent(p, name, new Map(Object.entries(body)) as never);
  const told = (p: Player, name: string) => sent.get(p.accountKey)!.filter((e) => e.name === name).map((e) => e.body);
  return { store, social, add, ev, told, sent, tick: (ms: number) => { now += ms; }, stop: () => { social.stop(); store.close(); } };
}
const root = new URL('../../', import.meta.url);
const opts = existsSync(new URL('play/index.html', root)) ? {} : { skip: 'play/ and openmw/ are not part of the server image' };
const file = (p: string) => readFileSync(new URL(p, root), 'utf8');

test('2839: a friend request and a "come to me" can be declined: the card goes, the asker hears nothing, no block is needed', (t) => {
  const w = world();
  t.after(w.stop);
  const a = w.add('ann'), b = w.add('ben');
  assert.equal(w.social.requestFriend(a, 'ben'), 'sent');
  w.ev(b, 'FriendDecline', { acct: 'ann' });
  assert.equal(w.store.pendingFor('ben', 1_700_000_000_000).length, 0);
  assert.deepEqual(w.told(b, 'SocialResult').at(-1), { op: 'FriendDecline', ok: true, detail: 'ok' });
  assert.ok(w.told(b, 'FriendList').length > 0, 'the list without the card');
  assert.equal(w.social.acceptFriend(b, 'ann'), 'no_request');
  assert.equal(w.store.blockedEitherWay('ann', 'ben'), false);
  w.store.addFriend('ann', 'ben', 1);
  assert.equal(w.social.invite(a, 'ben'), 'ok');
  w.ev(b, 'InviteDecline', { acct: 'ann' });
  assert.deepEqual(w.store.invitesFor('ben', 1_700_000_000_000), []);
  assert.deepEqual(w.told(b, 'SocialResult').at(-1), { op: 'InviteDecline', ok: true, detail: 'ok' });
  assert.equal(w.told(a, 'SocialResult').length, 0, 'the asker is not told');
});

test('2839: the buttons, the way to the server and the words are there', opts, () => {
  const page = file('play/index.html'), global = file('openmw/files/data/scripts/mp/global.lua'), lua = file('openmw/files/data/scripts/mp/social.lua');
  for (const op of ['FriendDecline', 'InviteDecline']) {
    assert.ok(page.includes(`cmd('social:${op}:'`), op);
    assert.ok(global.includes(`${op} = true`), `${op} on the whitelist`);
    assert.ok(lua.includes(`'${op}'`) && (STRINGS.en as Record<string, string>)[`cl.social.ok.${op}`], `${op} has words`);
  }
});

const T0 = 1_700_000_000_000;
test('2862: a block holds in a party: the frame has the name but no place, and no trip is offered', (t) => {
  const over: string[] = [];
  const w = world({ blockedNow: (p, acct) => { over.push(`${p.name}>${acct}`); } });
  t.after(w.stop);
  const a = w.add('ann'), b = w.add('ben'), c = w.add('cid');
  for (const p of [b, c]) { assert.equal(w.social.partyInvite(a, p.accountKey), 'ok'); assert.equal(w.social.partyAccept(p, 'ann'), 'ok'); }
  assert.equal(w.social.block(b, 'ann'), 'ok');
  assert.deepEqual(over, ['ben>ann']);
  w.social.pushPartyUpdates();
  const row = (to: Player, who: string) => (w.told(to, 'PartyUpdate').at(-1)!.members as Record<string, unknown>[]).find((m) => m.acct === who)!;
  for (const [to, who] of [[a, 'ben'], [b, 'ann']] as const) {
    assert.equal(row(to, who).name, who);
    for (const k of ['cell', 'x', 'y', 'z']) assert.equal(k in row(to, who), false, `${k} of ${who}`);
  }
  assert.equal(row(c, 'ann').cell, '0,0', 'the others see everybody');
  assert.equal(row(a, 'cid').x, 10);
  // Ann leads and takes the strider out of 0,0: Cid is asked along, Ben is not.
  Object.assign(a, { prevCellKey: '0,0', cellChangedAt: T0, cellKey: '9,9' });
  w.social.partyTravel(a, '0,0', 10);
  assert.equal(w.told(c, 'PartyFollowPrompt').length, 1);
  assert.equal(w.told(b, 'PartyFollowPrompt').length, 0);
});

test('2862: a trip offered before the block, or a \"come to me\", does not set one down beside the other any more', (t) => {
  for (const leaderBlocks of [true, false]) {
    const w = world({ summon: { enabled: true, fare: 0, cooldownMs: 0, denyCells: [] } as never });
    t.after(w.stop);
    const a = w.add('ann'), b = w.add('ben'), c = w.add('cid');
    for (const p of [b, c]) { assert.equal(w.social.partyInvite(a, p.accountKey), 'ok'); assert.equal(w.social.partyAccept(p, 'ann'), 'ok'); }
    Object.assign(a, { prevCellKey: '0,0', cellChangedAt: T0, cellKey: '9,9' });
    w.social.partyTravel(a, '0,0', 0);
    assert.equal(w.told(b, 'PartyFollowPrompt').length, 1, 'asked along');
    assert.equal(leaderBlocks ? w.social.block(a, 'ben') : w.social.block(b, 'ann'), 'ok');
    assert.equal(w.social.partyFollow(b, 'ann'), 'no_request');
    assert.equal(w.told(b, 'PartyFollowGo').length, 0);
    assert.equal(w.social.partyFollow(c, 'ann'), 'ok', 'whom nobody blocked rides');
    assert.equal(w.told(c, 'PartyFollowGo').length, 1);
  }
});

test('2862: a block ends the trade between the two, also one held while the other\'s line is down, and everybody keeps their own', (t) => {
  for (const down of [false, true]) {
    let trades: Trades | undefined;
    const w = world({ blockedNow: (p, acct) => trades!.blockedNow(p, acct) }); // as server.ts wires it
    t.after(w.stop);
    const a = w.add('ann'), b = w.add('ben'), c = w.add('cid');
    const packs = new Map<string, Item[]>([['ann', [{ id: 'gold_001', n: 50 }]], ['ben', [{ id: 'iron_cuirass', n: 1 }]]]);
    let back: Player | undefined; // Ben's next session
    trades = new Trades({ findByName: (n) => [a, back ?? b, c].find((p) => p.name === n), inventoryOf: (ch) => packs.get(ch) ?? [], setInventory: (ch, inv) => packs.set(ch, inv),
      send: (p, event, body) => p.peer.sendEvent(event, body as never), ledger: () => {}, now: () => T0, awayGraceMs: 30_000, later: () => () => {} });
    const ev = (p: Player, name: string, body: Record<string, string>) => trades!.handleEvent(p, name, new Map(Object.entries(body)) as never);
    ev(a, 'TradeRequest', { name: 'ben' }); ev(b, 'TradeAccept', { name: 'ann' });
    ev(a, 'TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 20 }]) }); ev(b, 'TradeOffer', { payload: JSON.stringify([{ id: 'iron_cuirass', n: 1 }]) });
    if (down) { trades.suspend(b, 'connection_lost'); (b as { inWorld: boolean }).inWorld = false; }
    assert.equal(w.social.block(a, 'cid'), 'ok');
    assert.equal(trades.partnerOf(a.id)?.name, 'ben', 'somebody else is blocked: the trade stays');
    assert.equal(w.social.block(a, 'ben'), 'ok');
    assert.equal(trades.partnerOf(a.id), undefined);
    assert.deepEqual(w.told(a, 'TradeEnd').at(-1), { ok: false, why: 'cancelled' });
    if (down) { back = { ...b, id: 9, inWorld: true } as Player; trades.rejoin(back); assert.equal(trades.partnerOf(9), undefined, 'nothing to come back to'); }
    assert.deepEqual(w.told(b, 'TradeEnd').at(-1), { ok: false, why: 'cancelled' }, 'and the card goes');
    assert.deepEqual([...packs], [['ann', [{ id: 'gold_001', n: 50 }]], ['ben', [{ id: 'iron_cuirass', n: 1 }]]]);
  }
});

test('2862: a block ends the duel between the two, and no other', () => {
  const mk = (id: number, name: string): Player => ({ id, name, accountKey: name, charId: name, cellKey: 'Balmora, Eight Plates', inWorld: true, x: 0, y: 0, z: 0 }) as unknown as Player;
  const ps = [mk(1, 'ann'), mk(2, 'ben'), mk(3, 'cid')], lines: string[] = [];
  const duel = new PvpConsent({ findByName: (n) => ps.find((p) => p.name === n), byId: (id) => ps.find((p) => p.id === id), now: () => T0,
    tell: (p, m) => { lines.push(`${p.name}:${m.code}`); } });
  const ask = (p: Player, n: string) => duel.handleEvent(p, 'DuelRequest', new Map([['name', n]]) as never);
  ask(ps[0]!, 'ben'); ask(ps[1]!, 'ann');
  assert.equal(duel.consent(1, 2), 'duel');
  duel.part(ps[2]!, ps[0]!);
  assert.equal(duel.consent(1, 2), 'duel', 'somebody else blocked: it goes on');
  lines.length = 0;
  duel.part(ps[1]!, ps[0]!);
  assert.equal(duel.consent(1, 2), undefined);
  assert.deepEqual(lines.sort(), ['ann:srv.pvp.duel_left', 'ben:srv.pvp.duel_left']);
  // ...and a challenge of before is no longer one that can be answered.
  ask(ps[0]!, 'cid'); duel.part(ps[2]!, ps[0]!); ask(ps[2]!, 'ann');
  assert.equal(duel.consent(1, 3), undefined);
});

test('2864: invitations nobody answered are held back like trades, over all kinds together; a yes starts anew; friends are not held', (t) => {
  const w = world();
  t.after(w.stop);
  const a = w.add('ann'), b = w.add('ben');
  const party = () => { const r = w.social.partyInvite(a, 'ben'); w.ev(b, 'PartyDecline', { acct: 'ann' }); w.tick(31_000); return r; };
  assert.equal(party(), 'ok');
  assert.equal(party(), 'ok');
  assert.equal(w.social.requestFriend(a, 'ben'), 'sent');
  w.ev(b, 'FriendDecline', { acct: 'ann' });
  assert.equal(party(), 'too_many_requests', 'three times without a yes');
  w.tick(10 * 60_000);
  assert.equal(party(), 'ok', 'ten minutes later');
  assert.equal(w.social.partyInvite(a, 'ben'), 'ok');
  assert.equal(w.social.partyAccept(b, 'ann'), 'ok');
  for (let i = 0; i < 3; i++) { w.social.partyLeave('ben'); w.tick(31_000); assert.equal(w.social.partyInvite(a, 'ben'), 'ok', `after a yes ${i}`); assert.equal(w.social.partyAccept(b, 'ann'), 'ok'); }
  w.social.partyLeave('ben'); w.tick(11 * 60_000);
  w.store.addFriend('ann', 'ben', 1);
  for (let i = 0; i < 6; i++) assert.equal(party(), 'ok', `a friend ${i}`);
});

test('2864: one stranger who asks again and again does not use up the places of the others', (t) => {
  const w = world();
  t.after(w.stop);
  const pest = w.add('pest'); w.add('ben');
  for (let i = 0; i < 3; i++) { assert.equal(w.social.partyInvite(pest, 'ben'), 'ok'); w.tick(31_000); }
  const others = Array.from({ length: 6 }, (_, i) => w.social.partyInvite(w.add(`s${i}`), 'ben'));
  assert.deepEqual(others, ['ok', 'ok', 'ok', 'ok', 'ok', 'too_many_requests']);
});

test('2863: "Nobody" also shuts out the whispers, trades and duels of strangers, until one writes to them first', () => {
  const got: { to: string; e: string; b: Record<string, unknown> }[] = [];
  const mk = (id: number, name: string): Player => ({ id, name, accountKey: name, charId: name, cellKey: 'Balmora, Eight Plates', inWorld: true, x: 0, y: 0, z: 0,
    peer: { sendEvent: (e: string, b: Record<string, unknown>) => void got.push({ to: name, e, b }) } }) as unknown as Player;
  const ann = mk(1, 'ann'), ben = mk(2, 'ben'), ps = [ann, ben];
  const findByName = (n: string) => ps.find((p) => p.name === n);
  // server.ts shutTo, for ann who chose "Nobody".
  const ctx = { roster: { activeForAccount: findByName, findByName, inWorld: () => ps },
    shutTo: (from: string, to: string): boolean => to === 'ann' && !hasWritten(ctx, to, from) } as unknown as ChatContext;
  const whisper = (p: Player, to: string, text: string) => handleChatSend(ctx, { onChat: () => true }, p, new Map([['text', text], ['channel', 'whisper'], ['to', to]]) as never);
  const heard = (n: string) => got.filter((g) => g.to === n && g.b.channel === 'whisper' && g.b.to === undefined).length;
  const shut = (f: Player, to: Player) => ctx.shutTo!(f.accountKey, to.accountKey);
  const asks: number[] = [], ends: string[] = [], lines: string[] = [];
  const trades = new Trades({ findByName, inventoryOf: () => [], setInventory: () => {}, ledger: () => {}, now: () => Date.now(), later: () => () => {}, shut,
    send: (p, e, b) => { if (e === 'TradeAsk') asks.push(p.id); else if (e === 'TradeEnd') ends.push(String(b.why)); } });
  const duel = new PvpConsent({ findByName, byId: (id) => ps.find((p) => p.id === id), now: () => Date.now(), shut, tell: (p, m) => { lines.push(`${p.name}:${m.code}`); } });
  const askTrade = (p: Player, n: string) => trades.handleEvent(p, 'TradeRequest', new Map([['name', n]]) as never);
  const askDuel = (p: Player, n: string) => duel.handleEvent(p, 'DuelRequest', new Map([['name', n]]) as never);
  whisper(ben, 'ann', 'hello'); askTrade(ben, 'ann'); askDuel(ben, 'ann');
  assert.equal(heard('ann'), 0);
  assert.deepEqual(asks, []);
  assert.deepEqual(ends, ['no_such_player']);
  assert.deepEqual(lines, ['ben:srv.pvp.nobody'], 'as if she were not here');
  // Her own challenge can be answered.
  askDuel(ann, 'ben'); askDuel(ben, 'ann');
  assert.equal(duel.consent(1, 2), 'duel');
  // ...and whom she writes to may write back, and ask.
  whisper(ann, 'ben', 'good day'); whisper(ben, 'ann', 'good day to you'); askTrade(ben, 'ann');
  assert.equal(heard('ann'), 1);
  assert.deepEqual(asks, [1]);
});
