// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1973 (finding 741): who walks a quest NPC with a friend beside it and is gone for a moment (a
// logout, a dropped connection, a peer restart) still has the NPC when they are back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', NEXT = '0,1', FAR = '6,6';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim' } } };
const REFS_Q = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: ['pilgrimage:10', 'pilgrimage:20'] } } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
/** The copy `f` sees in `cell`, if any. */
const sees = (w: GroupWorld, f: Friend, cell: string) => live(w, cell).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const SWEEPS = 2600; // one 2 s pass at least

/** `f`'s socket goes (`drop`: no goodbye) for longer than a sweep. */
async function leave(w: GroupWorld, f: Friend, drop = false): Promise<void> {
  if (drop) f.c.ws.terminate(); else f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === f.charId), `${f.name} is gone`);
  await settle(SWEEPS);
}
async function back(t: { after(fn: () => unknown): void }, w: GroupWorld, f: Friend, cell: string): Promise<void> {
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  const [x, y] = cell.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number];
  c.sendCellChange(cell, x, y, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === cell), `${f.name} is back`);
  f.c = c;
  f.me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!;
  f.id = f.me.id;
  w.awake(f);
}
const cross = async (w: GroupWorld, from: string, to: string, peer = w.peer, epoch = w.epoch) => {
  const K = live(w, from)[0]!.phase;
  peer.sendEvent('ActorCellChange', { cellKey: from, epoch, ref: contentRef(50), vphase: K, toCellKey: to, x: 4096, y: 12000, z: 0, rotZ: 0 });
  await until(() => live(w, to).length > 0, `the pilgrim is in ${to}`);
};

const wait = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.escortWaits?.[X];
const guest = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.escortGuests?.[X];

for (const drop of [false, true]) for (const leads of ['Avis', 'Brannoc']) {
  test(`finding 741: who started the escort ${drop ? 'loses the connection' : 'logs out'} beside a friend (${leads} leads the party) and is back: the NPC goes over the next border with both`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    if (leads === 'Avis') w.party(a, b); else w.party(b, a);
    await settle();
    assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
    await settle(300);
    await leave(w, a, drop);
    assert.equal(live(w, CELL)[0]?.follow, b.id, 'the friend beside it walks it on meanwhile');
    await back(t, w, a, CELL);
    assert.ok(sees(w, a, CELL), 'it is there');
    await until(() => live(w, CELL)[0]?.follow === a.id, 'it follows Avis again, whose escort it is', 6000);
    await w.walk(a, NEXT); await w.walk(b, NEXT);
    await cross(w, CELL, NEXT);
    await settle(300);
    assert.equal(own(w, a)?.t, 'moved', "Avis's own record knows where it is");
    assert.equal(guest(w, a), undefined, 'and Avis is no guest of the escort they started');
    assert.equal(wait(w, a)?.at?.cell, NEXT, 'it waits for Avis where it is now, not where it was');
    // Each in their own world again: neither loses it.
    assert.equal(w.server.social.partyLeave(a.me.accountKey), 'ok');
    await settle(SWEEPS);
    for (const p of [a, b]) assert.ok(sees(w, p, NEXT), `${p.name} still has it`);
    assert.equal(live(w, NEXT).length, 1, 'one NPC between them');
  });
}

test('finding 741: the friend walks the NPC on while the leader is away: the leader finds it with the friend', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await leave(w, a);
  await w.walk(b, NEXT);
  await cross(w, CELL, NEXT);
  await back(t, w, a, NEXT);
  await until(() => sees(w, a, NEXT) !== undefined, 'Avis sees the pilgrim beside Brannoc', 6000);
  assert.equal(live(w, NEXT).length, 1, 'one pilgrim, not two');
  assert.equal(wait(w, a)?.at?.cell, NEXT, 'and it waits for Avis there from now on');
});

test('finding 741: a leader who only stood in the way of a friend\'s escort and relogs gets the NPC back home', async (t) => {
  const w = await groupWorld(t, {}, REFS_Q);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.server.playerStore.update(b.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon');
  w.party(a, b);
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(b.me, CELL, CELL, X), 'forked');
  await settle(300);
  await leave(w, a);
  await back(t, w, a, FAR);
  await settle(SWEEPS);
  await w.walk(b, NEXT);
  await cross(w, CELL, NEXT);
  w.server.phaseFacts.set(b.charId, CELL, X, { t: 'moved', cell: NEXT, pos: [4100, 12100, 0], rot: [0, 0, 0] }); // Brannoc's quest is done
  await until(() => own(w, a) === undefined, 'the giver is home again in Avis\'s own world', 9000);
});

test('OT3-1973: the sim peer restarts mid-escort: the new one is told to stand the copy up, still following', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  w.peer.ws.terminate();
  await settle(SWEEPS);
  const peer = await TestClient.simPeer(w.server.port, 'peer-secret-1', 'simpeer-world-2');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  await settle(SWEEPS);
  const rows = peer.inbox.events.filter((e) => e.name === 'WorldCellState' && (e.value as { cellKey: string }).cellKey === CELL)
    .map((e) => (e.value as { variants?: { ref: string; follow?: number }[] }).variants ?? []);
  assert.equal(rows.at(-1)?.find((r) => r.ref === X)?.follow, a.id, 'the row stands it up behind Avis');
  await w.walk(a, NEXT); await w.walk(b, NEXT);
  await cross(w, CELL, NEXT, peer, (grant.value as { epoch: number }).epoch);
  await settle(300);
  for (const p of [a, b]) assert.ok(sees(w, p, NEXT), `${p.name} still has it`);
});
