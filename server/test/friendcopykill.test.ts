// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 631: TWO PARTY FRIENDS KILL A QUEST-ENABLED ACTOR TOGETHER, AND BOTH TAKE THE DEATH. The
// friend sees the leader's world, and takes the death of an actor their own world has too. That was
// asked after the leader's own `dead` fact had been written, so whenever the leader stood first in
// the roster (joined the server first) the friend's untouched world no longer matched: no `dead`
// fact and no OnDeath for the friend (the Skaal's werewolves, the tomb's hunters, Raven Rock's
// draugr), and a quest that counts them stayed short. An actor only the leader's quest shows is
// still the leader's alone (finding 066).
// Finding 1006: the same mistake once more, for an actor that stands in the base world as well (its
// place is enabled in the game files, or another player's world changed it): whether a witness's
// world holds the copy was still asked after the leader's `dead` fact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { BASE_PHASE } from '../src/phase/peertags';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0', PEER_PASS = 'peer-pass', X = 'c:63:1';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

/** Two friends beside a quest-enabled actor; the friend lands the killing blow. */
async function kill(t: test.TestContext, leaderFirst: boolean, shows: 'both by quest' | 'both by script' | 'leader only', base = false, how: 'beside' | 'a stranger' | 'elsewhere' | 'leader needs them' = 'beside') {
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dir, 'phase-refs.json'), JSON.stringify({ [CELL]: { 'c:63:0': { id: 'skaal_werewolf1', ops: ['disable', 'enable'] } } }));
  writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({ skaalwere1script: { run: 'client' } }));
  // One quest wants the actor dead; in another they still have a line at 10.
  writeFileSync(pathJoin(dir, 'story-kills.json'), JSON.stringify({ skaal_werewolf1: [{ quest: 'q_kill', index: 20 }] }));
  writeFileSync(pathJoin(dir, 'story-talk.json'), JSON.stringify({ skaal_werewolf1: [['q_need', 10, 10]] }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    return { c, me: server.roster.inWorld().find((p) => p.name === name)! };
  };
  const one = await join('Avis'), two = await join('Brannoc');
  const [lead, friend] = leaderFirst ? [one, two] : [two, one];
  const facts = shows === 'both by quest' ? [lead, friend] : shows === 'leader only' ? [lead] : [];
  for (const w of facts) assert.equal(server.phaseFacts.set(w.me.charId, CELL, X, { t: 'enabled' }), true);
  if (how !== 'a stranger') {
    assert.equal(server.social.partyInvite(lead.me, friend.me.accountKey), 'ok');
    assert.equal(server.social.partyAccept(friend.me, lead.me.accountKey), 'ok');
  }
  if (how === 'leader needs them') {
    await server.playerStore.update(lead.me.charId, (d) => { d.journal = { ...d.journal, q_need: 10 }; });
    await server.playerStore.update(friend.me.charId, (d) => { d.journal = { ...d.journal, q_kill: 10 }; });
  }
  // The body carries a quest's item: it is owed to whoever holds the death.
  const paid: string[] = [], pay = server.world.onCapturedDeath;
  server.world.questItemsCarriedBy = () => ['mantle of woe'];
  server.world.onCapturedDeath = (chars, ...rest) => { paid.push(...chars); pay?.(chars, ...rest); };
  if (how === 'elsewhere') friend.c.sendCellChange('40,40', 331776, 331776, 0);
  const killers = how === 'a stranger' || how === 'elsewhere' ? [lead] : how === 'leader needs them' ? [friend] : [friend, lead];
  await settle(400);
  if (facts.length) server.world.phaseStream.peerState(CELL, { [X]: [...(base ? [BASE_PHASE] : []), server.phases.keyOf(lead.me.charId, CELL)!] });
  assert.equal(server.world.refInBase(CELL, X), base || !facts.length);
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch: (grant.value as { epoch: number }).epoch, deathNo: 1,
    killedRecordId: 'skaal_werewolf1', killerPlayerId: killers[0]!.me.id, hitters: killers.map((w) => w.me.id) });
  const credited = killers.at(-1)!.c;
  await credited.waitUntil(() => credited.inbox.events.some((e) => e.name === 'ActorDeath'), 'the killer sees it');
  await settle(300);
  const of = (w: typeof lead) => ({ fact: server.world.viewerFacts?.(w.me.charId, CELL)?.[X]?.t,
    shown: w.c.inbox.events.filter((e) => e.name === 'ActorDeath').length, onDeath: w.c.inbox.events.filter((e) => e.name === 'ActorOnDeath').length });
  return { lead: of(lead), friend: of(friend), paid: { lead: paid.includes(lead.me.charId), friend: paid.includes(friend.me.charId) } };
}

for (const first of [true, false]) {
  const who = first ? 'the leader joined first' : 'the friend joined first';
  for (const shows of ['both by quest', 'both by script'] as const) {
    test(`finding 631 wired: both friends take the death and its OnDeath (${who}, shown to ${shows})`, async (t) => {
      const r = await kill(t, first, shows);
      assert.deepEqual(r.lead, { fact: 'dead', shown: 1, onDeath: 1 });
      assert.deepEqual(r.friend, { fact: 'dead', shown: 1, onDeath: 1 });
    });
  }
  test(`finding 631 wired: an actor only the leader's quest shows is the leader's kill alone (${who})`, async (t) => {
    const r = await kill(t, first, 'leader only');
    assert.deepEqual(r.lead, { fact: 'dead', shown: 1, onDeath: 1 });
    assert.deepEqual(r.friend, { fact: undefined, shown: 1, onDeath: 0 });
    assert.deepEqual(r.paid, { lead: true, friend: false }, 'finding 2553: in the friend\'s own world he lives, with the thing on him');
  });
  test(`finding 1006 wired: both friends take the death of an actor the base world holds too (${who})`, async (t) => {
    const r = await kill(t, first, 'both by quest', true);
    assert.deepEqual(r.lead, { fact: 'dead', shown: 1, onDeath: 1 });
    assert.deepEqual(r.friend, { fact: 'dead', shown: 1, onDeath: 1 });
    assert.deepEqual(r.paid, { lead: true, friend: true }, 'what the body carried is owed to both');
  });
  test(`finding 1006 wired: the friend sees it die when only the leader's quest changed it, and keeps their own (${who})`, async (t) => {
    const r = await kill(t, first, 'leader only', true);
    assert.deepEqual(r.lead, { fact: 'dead', shown: 1, onDeath: 1 });
    assert.deepEqual(r.friend, { fact: undefined, shown: 1, onDeath: 0 });
    assert.deepEqual(r.paid, { lead: true, friend: false }, 'finding 2553: in the friend\'s own world he lives, with the thing on him');
  });
  for (const how of ['a stranger', 'elsewhere'] as const) for (const base of [true, false]) {
    test(`finding 1006 wired: ${how === 'elsewhere' ? 'a friend in another place' : how} has no part in the kill (${who}${base ? ', the base world holds the actor too' : ''})`, async (t) => {
      const r = await kill(t, first, 'both by quest', base, how);
      assert.deepEqual(r.lead, { fact: 'dead', shown: 1, onDeath: 1 });
      assert.deepEqual({ fact: r.friend.fact, onDeath: r.friend.onDeath }, { fact: 'enabled', onDeath: 0 });
    });
  }
  for (const base of [true, false]) test(`finding 1006 wired: a friend's kill of somebody the leader still needs is the friend's (${who}${base ? ', the base world holds the actor too' : ''})`, async (t) => {
    const r = await kill(t, first, 'both by quest', base, 'leader needs them');
    assert.deepEqual(r.friend, { fact: 'dead', shown: 1, onDeath: 1 });
    assert.deepEqual({ fact: r.lead.fact, onDeath: r.lead.onDeath }, { fact: 'enabled', onDeath: 0 });
    assert.deepEqual(r.paid, { lead: false, friend: true }, 'and so is what the body carried');
  });
}
