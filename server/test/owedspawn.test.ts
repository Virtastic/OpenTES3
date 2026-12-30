// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 481: A SCRIPT-PLACED KILL TARGET WAS LOST FOR GOOD. Navil Ienith's script places
// Ranes Ienith (PlaceAtPC) once, when Navil is hit or dies; Ranes stands nowhere in the game files.
// MT_WritNavil 75..100 and TG_KillIenith 100 need Ranes dead. The spawn is private (OT3-278) and went
// away after 15 min, at the owner's logout, when the cell was released and at a peer or server
// restart, while the script's doOnce and Navil's death stayed. In vanilla Ranes waits in the save.
// A spawn whose record a quest stage needs dead is now owed to its character until they killed it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { WorldState } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-481';
const CELL = '0,0';
const AWAY = '20,20';
type Body = Record<string, unknown>;
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);

async function rig(t: test.TestContext, dataDir = tmpDataDir(), source?: string, from?: number) {
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify({ storyActors: {}, questAttacks: [['sent_to_say', 'sent_to_say', 'q_thief', '90'], ['warden', 'target_spawned', 'q_thief', '90']] }));
  writeFileSync(pathJoin(dataDir, 'phase-refs.json'), '{}');
  writeFileSync(pathJoin(dataDir, 'story-kills.json'), JSON.stringify({ target_spawned: [{ quest: 'q_writ', index: 100, ...(source ? { source } : {}), ...(from ? { from } : {}) }] }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true } },
  });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  let closed = false;
  const close = async () => { if (!closed) { closed = true; await server.flush(); await server.close(); } };
  t.after(close);
  const peerIn = async (peerName?: string) => {
    const peer = await TestClient.simPeer(server.port, PEER_PASS, peerName);
    t.after(() => peer.close());
    peer.sendCellChange(CELL, 0, 0, 0);
    const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
    return { peer, epoch: (grant.value as { epoch: number }).epoch };
  };
  const enter = async (c: TestClient, name: string, cell = CELL) => {
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cell), `${name} in ${cell}`);
    return server.roster.inWorld().find((p) => p.name === name)!.id;
  };
  const join = async (name: string, existing = false) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
    const id = await enter(c, name);
    // The test character never went through creation; a relog would count as still in it.
    server.roster.inWorld().find((p) => p.name === name)!.inChargen = false;
    return { c, id };
  };
  return { server, close, dataDir, peerIn, enter, join };
}

const target = { tempId: 0, actor: true, recordId: 'target_spawned', cellKey: CELL, x: 10, y: 20, z: 30, rotZ: 0, count: 1 };
const asksFor = (peer: TestClient, recordId = target.recordId) => evs(peer, 'QuestSpawn').filter((v) => v['recordId'] === recordId);
let temp = 1000;
/** The script asks, the peer places it and names it: its net id. */
async function place(who: { c: TestClient; id: number }, peer: TestClient, spawn: Body = target): Promise<number> {
  who.c.sendEvent('ObjectSpawnRequest', spawn as never);
  await peer.waitUntil(() => asksFor(peer, String(spawn['recordId'])).length > 0, 'the script\'s ask');
  return name(who.id, peer, spawn);
}
async function name(forId: number, peer: TestClient, spawn: Body = target): Promise<number> {
  const tempId = ++temp;
  peer.sendEvent('ObjectSpawnRequest', { ...spawn, tempId, forId } as never);
  return ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
}
const again = async (peer: TestClient, why: string) => {
  await peer.waitUntil(() => asksFor(peer).length > 0, why, 15_000);
  return asksFor(peer)[0]!;
};

test('the kill target a script placed once stands again when its character logs back in', async (t) => {
  const r = await rig(t);
  const { peer } = await r.peerIn();
  const a = await r.join('Ann');
  await place(a, peer);
  peer.inbox.events.length = 0;
  a.c.close();
  await peer.waitEvent('ObjectDelete');
  peer.inbox.events.length = 0;
  const back = await r.join('Ann', true);
  const ask = await again(peer, 'the target is asked for again');
  assert.deepEqual([ask['forId'], ask['private'], ask['x'], ask['y'], ask['z'], ask['count']], [back.id, true, 10, 20, 30, 1]);
  await name(back.id, peer);
  peer.inbox.events.length = 0;
  await settle(6000);
  assert.equal(asksFor(peer).length, 0, 'one body, not one per pass');
});

test('it stands again after a server restart, and nobody else is given it', async (t) => {
  const r = await rig(t);
  const { peer } = await r.peerIn();
  const a = await r.join('Ann');
  await place(a, peer);
  a.c.close(); peer.close();
  await r.close();
  const r2 = await rig(t, r.dataDir);
  const second = await r2.peerIn('simpeer-second'); // a peer registers its name once
  await r2.join('Ben');
  await settle(6000);
  assert.equal(asksFor(second.peer).length, 0, 'a stranger in the cell calls nothing up');
  const back = await r2.join('Ann', true);
  assert.equal((await again(second.peer, 'asked for again after the restart'))['forId'], back.id);
});

test('killed: it is owed no more', async (t) => {
  const r = await rig(t);
  const { peer, epoch } = await r.peerIn();
  const a = await r.join('Ann');
  const net = await place(a, peer);
  peer.sendEvent('ActorDeath', { net, cellKey: CELL, epoch, deathNo: 1, killerPlayerId: a.id, killedRecordId: target.recordId } as never);
  await a.c.waitEvent('WorldKillCount', (v) => (v as { refId: string }).refId === target.recordId);
  peer.inbox.events.length = 0;
  a.c.close();
  await peer.waitEvent('ObjectDelete');
  peer.inbox.events.length = 0;
  await r.join('Ann', true);
  await settle(6000);
  assert.equal(asksFor(peer).length, 0);
});

test('an ambusher no quest needs dead still goes for good', async (t) => {
  const r = await rig(t);
  const { peer } = await r.peerIn();
  const a = await r.join('Ann');
  const other = { ...target, recordId: 'ambusher' };
  await place(a, peer, other);
  peer.inbox.events.length = 0;
  a.c.close();
  await peer.waitEvent('ObjectDelete');
  peer.inbox.events.length = 0;
  await r.join('Ann', true);
  await settle(6000);
  assert.equal(asksFor(peer, 'ambusher').length, 0);
});

test('the TTL does not take a living target away from the character standing there', async (t) => {
  const r = await rig(t);
  const { peer } = await r.peerIn();
  const a = await r.join('Ann');
  const ttl = WorldState.PRIVATE_SPAWN_TTL_MS;
  t.after(() => { WorldState.PRIVATE_SPAWN_TTL_MS = ttl; });
  await place(a, peer);
  const other = { ...target, recordId: 'ambusher' };
  const netOther = await place(a, peer, other);
  peer.inbox.events.length = 0;
  WorldState.PRIVATE_SPAWN_TTL_MS = 100;
  await peer.waitEvent('ObjectDelete', (v) => (v as { net: number }).net === netOther, 15_000);
  await settle(2500);
  assert.deepEqual(evs(peer, 'ObjectDelete').map((v) => v['net']), [], 'only the ambusher timed out');
  assert.equal(asksFor(peer).length, 0);
});

test('its cell was let go while its character was away: the peer still has it, so it is not placed twice', async (t) => {
  const r = await rig(t);
  const { peer } = await r.peerIn();
  const a = await r.join('Ann');
  const net = await place(a, peer);
  await r.enter(a.c, 'Ann', AWAY);
  peer.inbox.events.length = 0;
  peer.sendCellChange(AWAY, 0, 0, 0); // finding 445: a connected peer keeps the actors of a cell it lets go
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === AWAY);
  await settle();
  peer.sendCellChange(CELL, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  await r.enter(a.c, 'Ann');
  await settle(6000);
  assert.deepEqual(evs(peer, 'ObjectDelete').filter((v) => v['net'] === net), [], 'never taken away');
  assert.equal(asksFor(peer).length, 0, 'and not asked for a second time');
});

// Finding 903: the row of a private spawn outlives the engine that had its body, so the next one builds
// the target from it, where it stood, instead of being asked for a second.
test('the peer died while its character was away: the new one builds the target from its row, once', async (t) => {
  const r = await rig(t);
  const first = await r.peerIn();
  const a = await r.join('Ann');
  const net = await place(a, first.peer);
  await r.enter(a.c, 'Ann', AWAY);
  first.peer.close();
  await settle(500);
  const { peer } = await r.peerIn('simpeer-two');
  const st = await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
  assert.deepEqual((st.value as { placed: { netId: number }[] }).placed.map((p) => p.netId), [net]);
  await r.enter(a.c, 'Ann');
  await settle(6000);
  assert.equal(asksFor(peer).length, 0, 'not placed twice');
});

// Finding 1432 (OT3-2647's rest): Ranes' own script writes MT_WritNavil 80/90 when the death animation has ended. Whoever had
// left by then had the kill counted, was owed nothing more, and stood at 75/85 for good ("both must be executed").
const SCRIPT = 'script:bill_mt_writnavil2';
async function killed(peer: TestClient, epoch: number, a: { c: TestClient; id: number }, net: number, deathNo = 1): Promise<void> {
  const n = evs(a.c, 'WorldKillCount').length;
  peer.sendEvent('ActorDeath', { net, cellKey: CELL, epoch, deathNo, killerPlayerId: a.id, killedRecordId: target.recordId } as never);
  await a.c.waitUntil(() => evs(a.c, 'WorldKillCount').length > n, 'the kill is counted');
}

test('finding 1432: killed, and gone before its script had read the death: it stands there again, by a logout and by the door', async (t) => {
  const r = await rig(t, undefined, SCRIPT);
  const { peer, epoch } = await r.peerIn();
  const a = await r.join('Ann');
  await killed(peer, epoch, a, await place(a, peer));
  await settle();
  a.c.close();
  await peer.waitEvent('ObjectDelete');
  peer.inbox.events.length = 0;
  const back = await r.join('Ann', true);
  assert.equal((await again(peer, 'placed again after the logout'))['forId'], back.id);
  const net = await name(back.id, peer);
  await killed(peer, epoch, back, net, 1);
  await r.enter(back.c, 'Ann', AWAY);
  await settle(1500);
  peer.inbox.events.length = 0;
  await r.enter(back.c, 'Ann');
  await again(peer, 'placed again after the door');
  assert.ok(evs(peer, 'ObjectDelete').some((v) => v['net'] === net), 'the body that lies there goes first');
});

test('finding 1432: a stage that has come, the body seen to the end, or a script with nothing to write: it is owed no more', async (t) => {
  const show = WorldState.DEATH_SHOW_MS;
  t.after(() => { WorldState.DEATH_SHOW_MS = show; });
  for (const how of ['stage', 'seen', 'past it', 'no writ'] as const) {
    WorldState.DEATH_SHOW_MS = how === 'seen' ? 1000 : show;
    const r = await rig(t, undefined, SCRIPT, how === 'no writ' ? 1 : undefined);
    const { peer, epoch } = await r.peerIn();
    const a = await r.join('Ann');
    if (how === 'past it') { a.c.sendEvent('JournalEntry', { questId: 'q_writ', index: 100 }); await settle(); }
    await killed(peer, epoch, a, await place(a, peer));
    if (how === 'stage') a.c.sendEvent('JournalEntry', { questId: 'q_writ', index: 100 });
    await settle(2500);
    a.c.close();
    await peer.waitEvent('ObjectDelete');
    peer.inbox.events.length = 0;
    await r.join('Ann', true);
    await settle(5000);
    assert.equal(asksFor(peer).length, 0, how);
    await r.close();
  }
});

// Finding 2546 (OT3-3367): Lucan Ostorius's second self is placed once behind who did not deliver the weapons; within 300 units he says his
// words, which write MV_ThiefTrader 90 and set him on them. No quest needs him dead, so a page loaded anew before the words lost him.
const sent = { ...target, recordId: 'sent_to_say' };
test('finding 2546: somebody sent to say his words stands again after a reload, until they are said', async (t) => {
  const r = await rig(t);
  const { peer } = await r.peerIn();
  const a = await r.join('Ann');
  await place(a, peer, sent);
  const charId = r.server.roster.get(a.id)!.charId;
  peer.inbox.events.length = 0;
  a.c.close();
  await peer.waitEvent('ObjectDelete');
  peer.inbox.events.length = 0;
  const back = await r.join('Ann', true);
  await peer.waitUntil(() => asksFor(peer, 'sent_to_say').length > 0, 'he is asked for again', 15_000);
  assert.deepEqual([asksFor(peer, 'sent_to_say')[0]!['forId'], asksFor(peer, 'sent_to_say')[0]!['private']], [back.id, true]);
  await name(back.id, peer, sent);
  r.server.playerStore.update(charId, (d) => { (d.journal ??= {})['Q_Thief'] = 90; }); // his words
  await settle(4500);
  assert.equal(r.server.playerStore.getCached(charId)?.owedSpawns, undefined, 'said: nothing is owed any more');
  back.c.close();
  await peer.waitEvent('ObjectDelete');
  peer.inbox.events.length = 0;
  await r.join('Ann', true);
  await settle(6000);
  assert.equal(asksFor(peer, 'sent_to_say').length, 0);
});

test('finding 2546: the goods were delivered before he spoke, or he fell first: he does not come again', async (t) => {
  const r = await rig(t);
  const { peer, epoch } = await r.peerIn();
  for (const [who, over] of [['Ann', 'delivered'], ['Ben', 'killed']] as const) {
    const a = await r.join(who);
    peer.inbox.events.length = 0;
    const net = await place(a, peer, sent), charId = r.server.roster.get(a.id)!.charId;
    if (over === 'delivered') r.server.playerStore.update(charId, (d) => { (d.journal ??= {})['q_thief'] = 100; });
    else {
      peer.sendEvent('ActorDeath', { net, cellKey: CELL, epoch, deathNo: 1, killerPlayerId: a.id, killedRecordId: 'sent_to_say' } as never);
      await a.c.waitEvent('WorldKillCount', (v) => (v as { refId: string }).refId === 'sent_to_say');
    }
    peer.inbox.events.length = 0;
    a.c.close();
    await peer.waitEvent('ObjectDelete');
    peer.inbox.events.length = 0;
    const back = await r.join(who, true);
    await settle(6000);
    assert.equal(asksFor(peer, 'sent_to_say').length, 0, over);
    back.c.close();
    await settle(500);
  }
});

test('finding 2528: a kill target asked for and not placed yet when the server stops is asked for after it', async (t) => {
  const r = await rig(t);
  const { peer } = await r.peerIn();
  const a = await r.join('Ann');
  a.c.sendEvent('ObjectSpawnRequest', target as never);
  await again(peer, 'the script\'s ask');
  await r.close();
  const r2 = await rig(t, r.dataDir);
  const { peer: next } = await r2.peerIn('simpeer-after');
  const back = await r2.join('Ann', true);
  assert.equal((await again(next, 'asked for again'))['forId'], back.id);
});
