// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-274 (P12): ghosts. Engagement start/end and linger, per-viewer ghost on/off (bystander yes,
// same-phase party member no, far viewer no), ghost target subscription and its ghost-addressed
// poses reaching only subscribers, late joiner, a phase change ending the ghost, the cap
// (nearest first), refusals of requests naming a ghost, and nothing at all in an unphased world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Ghosts, ghostBatch, isGhostNetRef, GHOST_ID_BASE, LINGER_MS, type GhostDeps } from '../src/phase/ghosts';
import { PhaseStreamState } from '../src/phase/stream';
import { cellsVisible } from '../src/core/movement';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { ActorEntry } from '../src/proto/movement';

// ------------------------------------------------------------------ pure

type Sent = { to: number; name: string; body: Record<string, unknown> };

function rig() {
  let now = 1000;
  const timers: { at: number; fn: () => void; dead?: boolean }[] = [];
  const sent: Sent[] = [];
  const players = new Map<number, Player>();
  /** viewer id -> phase key ('base' default) */
  const keyOf = new Map<number, string>();
  /** refKey -> phases it is present in (absent = everywhere) */
  const tags = new Map<string, string[]>();
  const dead = new Set<string>();
  const mk = (id: number, cellKey: string, x = 0, y = 0, extra: Partial<Player> = {}): Player => {
    const p = { id, name: `p${id}`, inWorld: true, cellKey, pose: { x, y, z: 0 }, peer: {
      sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ to: id, name, body }) } , ...extra } as unknown as Player;
    players.set(id, p);
    return p;
  };
  const deps: GhostDeps = {
    get: (id) => players.get(id),
    near: (cellKey, fn) => { for (const p of players.values()) if (cellsVisible(p.cellKey, cellKey)) fn(p); },
    present: (v, _c, refKey, vphase) => {
      const k = keyOf.get(v.id) ?? 'base';
      if (vphase !== undefined) return k === vphase;
      const t = tags.get(refKey);
      return t === undefined || t.includes(k);
    },
    setIdOf: (_c, refKey, vphase) => (vphase !== undefined ? 7 : tags.has(refKey) ? 9 : undefined),
    dead: (_c, refKey) => dead.has(refKey),
    refBody: (refKey) => ({ refKey }),
    now: () => now,
    setTimer: (fn, ms) => { const t = { at: now + ms, fn }; timers.push(t); return t; },
    clearTimer: (t) => { (t as { dead?: boolean }).dead = true; },
  };
  const ghosts = new Ghosts(deps);
  const advance = (ms: number) => {
    now += ms;
    for (const t of [...timers]) if (!t.dead && t.at <= now) { t.dead = true; t.fn(); }
  };
  const of = (to: number, name?: string) => sent.filter((s) => s.to === to && (name === undefined || s.name === name));
  return { ghosts, sent, mk, keyOf, tags, dead, advance, of, players };
}

test('pure: a fight with a variant ghosts the fighter and the variant for the bystander only', () => {
  const r = rig();
  const b = r.mk(1, '0,0');           // the fighter, phase K
  const a = r.mk(2, '0,0', 100, 0);   // bystander, base
  const m = r.mk(3, '0,0', 50, 0);    // party member in K
  r.mk(4, '5,5');                     // far
  r.mk(5, '0,0', 0, 0, { system: true }); // the peer
  r.keyOf.set(1, 'K'); r.keyOf.set(3, 'K');
  r.ghosts.engage(b.id, 'fight', '0,0', 'c:50:0', { vphase: 'K', actor: true });
  assert.deepEqual(r.of(a.id).map((s) => s.name).sort(), ['GhostActor', 'PlayerGhost']);
  assert.deepEqual(r.of(a.id, 'PlayerGhost')[0]!.body, { id: 1, on: true });
  const ga = r.of(a.id, 'GhostActor')[0]!.body;
  assert.equal(ga['of'], 1);
  assert.equal(ga['cellKey'], '0,0');
  assert.ok((ga['gid'] as number) > GHOST_ID_BASE);
  assert.equal(r.of(m.id).length, 0, 'a party member in K sees B and X solid');
  assert.equal(r.of(4).length, 0, 'a far viewer gets nothing');
  assert.equal(r.of(5).length, 0, 'the peer gets nothing');
  assert.equal(r.of(b.id).length, 0, 'the fighter is never a ghost to themselves');
  const groups = r.ghosts.groupsFor('0,0', 7)!;
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0]!.players.map((p) => p.id), [a.id], 'only the bystander subscribes to K\'s batch as a ghost');
  assert.equal(groups[0]!.gids.get('c:50:0'), ga['gid']);
  assert.equal(r.ghosts.groupsFor('0,0', 8), undefined);

  // Repeated blows: no new events (no per-hit work on the wire).
  const before = r.sent.length;
  r.ghosts.engage(b.id, 'fight', '0,0', 'c:50:0', { vphase: 'K', actor: true });
  assert.equal(r.sent.length, before);

  // The variant dies: the ghost target flips to a corpse at once; both end after the linger.
  r.dead.add('c:50:0');
  r.ghosts.releaseRef('0,0', 'c:50:0', 'K');
  assert.equal(r.of(a.id, 'GhostActor').at(-1)!.body['dead'], true);
  r.advance(LINGER_MS - 1);
  assert.equal(r.of(a.id, 'GhostActorEnd').length, 0, 'still lingering');
  r.advance(1);
  assert.deepEqual(r.of(a.id, 'PlayerGhost').at(-1)!.body, { id: 1, on: false });
  assert.deepEqual(r.of(a.id, 'GhostActorEnd').map((s) => s.body['gid']), [ga['gid']]);
  assert.ok(LINGER_MS < 2000, 'both ghosts end within 2 s of the fight ending');
  assert.equal(r.ghosts.groupsFor('0,0', 7), undefined, 'no subscribers left');
  assert.deepEqual(r.ghosts.stats(), { engaged: 0, ghostPlayers: 0, ghostTargets: 0, maxTargetsPerViewer: 0, subscribers: 0 });
});

test('pure: talk / follow / loot / use, and the linger keeps a ghost from flickering', () => {
  const r = rig();
  const b = r.mk(1, '0,0');
  const a = r.mk(2, '0,0');
  r.keyOf.set(1, 'K');
  r.tags.set('c:7:0', ['K']);     // an NPC only in K (dead/disabled for A)
  r.tags.set('c:8:0', ['K']);     // a chest only in K
  r.ghosts.engage(b.id, 'talk', '0,0', 'c:7:0', { actor: true });
  assert.equal(r.of(a.id, 'PlayerGhost').length, 1);
  assert.equal(r.of(a.id, 'GhostActor').length, 1, 'the NPC B talks to is a ghost for A');
  r.ghosts.release(b.id, 'talk', 'c:7:0');
  r.advance(500);
  r.ghosts.engage(b.id, 'talk', '0,0', 'c:7:0', { actor: true }); // talks again inside the linger
  r.advance(LINGER_MS * 2);
  assert.equal(r.of(a.id, 'PlayerGhost').length, 1, 'no off/on flicker');
  r.ghosts.release(b.id, 'talk');
  r.advance(LINGER_MS);
  assert.equal(r.of(a.id, 'PlayerGhost').at(-1)!.body['on'], false);

  // A plain object: B is a ghost, the chest gets no copy.
  r.sent.length = 0;
  r.ghosts.engage(b.id, 'use', '0,0', 'c:8:0', { pulse: true });
  assert.deepEqual(r.of(a.id).map((s) => s.name), ['PlayerGhost']);
  r.advance(LINGER_MS);
  assert.deepEqual(r.of(a.id).map((s) => [s.name, s.body['on']]), [['PlayerGhost', true], ['PlayerGhost', false]]);

  // Loot pulses refresh; a follow is open until released.
  r.sent.length = 0;
  r.ghosts.engage(b.id, 'loot', '0,0', 'c:8:0', { pulse: true, linger: 5000 });
  r.advance(4000);
  r.ghosts.engage(b.id, 'loot', '0,0', 'c:8:0', { pulse: true, linger: 5000 });
  r.advance(4000);
  assert.equal(r.of(a.id, 'PlayerGhost').length, 1, 'still looting');
  r.advance(1000);
  assert.equal(r.of(a.id, 'PlayerGhost').at(-1)!.body['on'], false);
  r.sent.length = 0;
  r.ghosts.engage(b.id, 'follow', '0,0', 'c:7:0', { actor: true });
  r.advance(60_000);
  assert.equal(r.of(a.id, 'GhostActorEnd').length, 0, 'open while the claim stands');
  r.ghosts.release(b.id, 'follow', 'c:7:0');
  r.advance(LINGER_MS);
  assert.equal(r.of(a.id, 'GhostActorEnd').length, 1);

  // An untagged ref is in everyone's phase: nothing.
  r.sent.length = 0;
  r.ghosts.engage(b.id, 'talk', '0,0', 'c:99:0', { actor: true });
  assert.equal(r.sent.length, 0);
});

test('pure: late joiner, phase change ending the ghost, logout', () => {
  const r = rig();
  const b = r.mk(1, '0,0');
  r.keyOf.set(1, 'K');
  r.ghosts.engage(b.id, 'fight', '0,0', 'c:50:0', { vphase: 'K', actor: true });
  assert.equal(r.sent.length, 0, 'nobody to tell');
  const a = r.mk(2, '1,0'); // arrives next door (Interest.moved -> touch)
  r.ghosts.touch();
  assert.deepEqual(r.of(a.id).map((s) => s.name).sort(), ['GhostActor', 'PlayerGhost'], 'a late joiner gets the current state');
  // A joins B's party (or kills their own X): their phase now contains the ref.
  r.keyOf.set(2, 'K');
  r.ghosts.touch();
  assert.deepEqual(r.of(a.id).slice(-2).map((s) => s.name).sort(), ['GhostActorEnd', 'PlayerGhost']);
  assert.equal(r.of(a.id, 'PlayerGhost').at(-1)!.body['on'], false, 'the solid view takes over');
  r.keyOf.set(2, 'base');
  r.ghosts.touch();
  assert.equal(r.of(a.id, 'PlayerGhost').at(-1)!.body['on'], true);
  // A walks away (out of the near tier).
  (a as { cellKey?: string }).cellKey = '9,9';
  r.ghosts.touch();
  assert.equal(r.of(a.id, 'PlayerGhost').at(-1)!.body['on'], false, 'beyond the near tier: nothing');
  (a as { cellKey?: string }).cellKey = '0,0';
  r.ghosts.touch();
  // B logs off: everything ends at once.
  r.players.delete(b.id);
  r.ghosts.forget(b.id);
  assert.equal(r.of(a.id, 'PlayerGhost').at(-1)!.body['on'], false);
  assert.equal(r.ghosts.active, false);
});

test('pure: ghost targets are capped per viewer, nearest engaged player first', () => {
  const r = rig();
  r.ghosts.cap = 2;
  const v = r.mk(10, '0,0', 0, 0);
  for (let i = 1; i <= 4; i++) {
    r.mk(i, '0,0', i * 100, 0);
    r.keyOf.set(i, `K${i}`);
  }
  for (let i = 4; i >= 1; i--) r.ghosts.engage(i, 'fight', '0,0', `c:${i}:0`, { vphase: `K${i}`, actor: true });
  const shown = r.ghosts.shownTargetsTo(v.id).map((t) => t.of).sort();
  assert.deepEqual(shown, [1, 2], 'the two nearest');
  assert.deepEqual(r.ghosts.shownPlayersTo(v.id), [1, 2, 3, 4], 'ghost players are not capped');
  assert.ok(r.ghosts.droppedByCap > 0);
  assert.equal(r.ghosts.stats().maxTargetsPerViewer, 2);
  r.ghosts.cap = 0;
  r.ghosts.touch();
  assert.equal(r.ghosts.shownTargetsTo(v.id).length, 0, 'cap 0: ghost players only');
});

test('pure: the ghost batch keeps only subscribed entries, addressed by ghost id', () => {
  const ent = (index: number, file: number, x: number) => {
    const b = Buffer.alloc(28);
    b.writeUInt32LE(index, 0); b.writeInt32LE(file, 4); b.writeFloatLE(x, 8);
    return b;
  };
  const payload = Buffer.concat([Buffer.from([0x11, 0x22, 0x33, 0x00, 3]), ent(50, 0, 1), ent(51, 0, 2), ent(9, -2, 3)]);
  const gid = GHOST_ID_BASE + 5;
  const out = ghostBatch(payload, new Map([['c:51:0', gid], ['n:9', gid + 1]]))!;
  assert.equal(out.length, 5 + 2 * 28);
  assert.deepEqual([...out.subarray(0, 4)], [0x11, 0x22, 0x33, 0x00], 'the epoch is kept');
  assert.equal(out.readUInt8(4), 2);
  assert.equal(out.readUInt32LE(5), gid);
  assert.equal(out.readInt32LE(9), -2, 'net form: the client decodes net = gid');
  assert.equal(out.readFloatLE(13), 2, 'the pose bytes are untouched');
  assert.equal(out.readUInt32LE(33), gid + 1);
  assert.equal(ghostBatch(payload, new Map([['c:77:0', gid]])), undefined, 'no subscribed entry: no copy');
  assert.equal(payload.readUInt32LE(5), 50, 'the original payload is not modified');
  assert.ok(isGhostNetRef(`n:${gid}`) && !isGhostNetRef('n:12') && !isGhostNetRef('c:1:0'));
});

test('pure: the stream names the set an actor rides', () => {
  const s = new PhaseStreamState();
  s.peerState('c', { 'c:1:0': ['base'], 'c:2:0': ['K'] }, [['K']]);
  assert.equal(s.setIdOf('c', 'c:1:0'), s.setIdOf('c', 'c:1:0', undefined));
  assert.ok(s.setIdOf('c', 'c:1:0') !== undefined);
  assert.equal(s.setIdOf('c', 'c:9:0', 'K'), s.setIdOf('c', 'c:2:0'), 'a variant rides [K]');
  assert.equal(s.setIdOf('c', 'c:9:0'), undefined, 'untagged');
  assert.equal(s.setIdOf('d', 'c:1:0'), undefined, 'unphased cell');
});

// ---------------------------------------------------------------------------- wired

const PEER_PASS = 'peer-secret-1';
const CELL = '0,0';
const ORIG = 'c:50:0';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 0 } });
const entry = (i: number): ActorEntry => ({ ref: { index: i, contentFile: 0 }, pose: { x: 100, y: 100, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const TAG = 16777216;
type Body = Record<string, unknown>;
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);

async function world(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const join = async (name: string, cellKey = CELL, x = 4096, y = 4096) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(cellKey, x, y, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cellKey), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id, name };
  };
  const sets = async (act: () => void): Promise<Record<string, number>> => {
    peer.inbox.events.length = 0;
    act();
    await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    await settle(50);
    const ps = peer.inbox.events.find((e) => e.name === 'ActorPhaseSets');
    return ps ? (ps.value as { sets: Record<string, number> }).sets : {};
  };
  return { server, peer, epoch, join, sets };
}

test('wired: B fights a variant of X beside A; A sees B and a ghost X; poses reach A under the ghost id; both end after the fight', async (t) => {
  const { server, peer, epoch, join, sets } = await world(t);
  const b = await join('Brannoc');            // the fighter, phase K
  const a = await join('Avis');               // bystander, base
  const far = await join('Faraway', '7,7', 7 * 8192 + 100, 7 * 8192 + 100);
  server.phaseFacts.set(b.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  const K = server.phases.keyOf(b.charId, CELL)!;
  assert.ok(K);
  for (const x of [a, b, far]) x.c.inbox.events.length = 0;
  const s = await sets(() => server.world.requestVariant(CELL, ORIG, K, { combat: b.id }));
  const kId = s[K]!;
  const baseId = s['base']!;
  await a.c.waitUntil(() => evs(a.c, 'GhostActor').length > 0, 'A is told about the ghost X');
  assert.deepEqual(evs(a.c, 'PlayerGhost'), [{ id: b.id, on: true }]);
  const ga = evs(a.c, 'GhostActor')[0]!;
  const gid = ga['gid'] as number;
  assert.ok(gid > GHOST_ID_BASE && ga['of'] === b.id && ga['cellKey'] === CELL);
  assert.equal(evs(b.c, 'PlayerGhost').length + evs(b.c, 'GhostActor').length, 0, 'B sees nothing new');
  assert.equal(evs(far.c, 'PlayerGhost').length, 0, 'beyond the near tier: nothing');

  // The poses: K's batch reaches B as is, and A as a ghost-addressed copy; the original's batch reaches A solid.
  for (const x of [a, b, far]) x.c.inbox.actorBatches.length = 0;
  for (let i = 0; i < 4; i++) {
    peer.sendActorMoveBatch(epoch + kId * TAG, [entry(50), entry(43)]);
    peer.sendActorMoveBatch(epoch + baseId * TAG, [entry(50)]);
  }
  await settle(500);
  const refsOf = (c: TestClient) => c.inbox.actorBatches.map((x) => x.batch.entries.map((e) => `${e.ref.index}:${e.ref.contentFile}`).join(','));
  assert.deepEqual(refsOf(b.c), Array(4).fill('50:0,43:0'), 'B: K\'s batches, byte-relayed');
  const aRefs = refsOf(a.c);
  assert.equal(aRefs.filter((r) => r === '50:0').length, 4, 'A: its own solid X');
  assert.equal(aRefs.filter((r) => r === `${gid}:-2`).length, 4, 'A: the ghost X, only that entry, by ghost id');
  assert.equal(aRefs.length, 8);
  assert.equal(far.c.inbox.actorBatches.length, 0);
  assert.ok(a.c.inbox.actorBatches.every((x) => x.batch.epoch === epoch), 'clients never see a tag');

  // A cannot hit, talk to or claim the ghost: refused server-side.
  peer.inbox.events.length = 0;
  a.c.sendEvent('CombatHit', { target: { net: gid, cellKey: CELL, epoch }, damage: { health: 5 }, strength: 1, sourceType: 'melee', successful: true });
  a.c.sendEvent('DialogueLock', { net: gid, cellKey: CELL, want: true });
  a.c.sendEvent('ActorAI', { net: gid, cellKey: CELL, epoch, combat: a.id, crime: true });
  const lock = await a.c.waitEvent('DialogueLockResult');
  assert.equal((lock.value as { granted: boolean }).granted, false);
  await settle();
  assert.equal(evs(peer, 'CombatHit').length + evs(peer, 'ActorAI').length, 0, 'nothing naming a ghost reaches the holder');

  // The variant dies: corpse at once, both ghosts end within 2 s.
  const t0 = Date.now();
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'smuggler' });
  await a.c.waitUntil(() => evs(a.c, 'GhostActor').some((g) => g['dead'] === true), 'the ghost X dies');
  await a.c.waitUntil(() => evs(a.c, 'GhostActorEnd').length > 0 && evs(a.c, 'PlayerGhost').length === 2, 'both ghosts end', 3000);
  assert.ok(Date.now() - t0 < 2000 + 300, `ended after ${Date.now() - t0} ms`);
  assert.deepEqual(evs(a.c, 'PlayerGhost')[1], { id: b.id, on: false });
  assert.deepEqual(evs(a.c, 'GhostActorEnd'), [{ gid }]);
  a.c.inbox.actorBatches.length = 0;
  peer.sendActorMoveBatch(epoch + kId * TAG, [entry(43)]);
  await settle(300);
  assert.equal(a.c.inbox.actorBatches.length, 0, 'no ghost poses after the end');
});

test('wired: an unphased world sends no ghost state and relays byte-identically', async (t) => {
  const { server, peer, epoch, join } = await world(t);
  const b = await join('Brannoc');
  const a = await join('Avis');
  b.c.sendEvent('DialogueLock', { ref: R(50), cellKey: CELL, want: true });
  assert.equal(((await b.c.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  b.c.sendEvent('ObjectActivated', { ref: R(51), cellKey: CELL });
  a.c.inbox.actorBatches.length = 0;
  const orig = a.c.inbox.actorBatches;
  peer.sendActorMoveBatch(epoch, [entry(50), entry(51)]);
  await a.c.waitUntil(() => orig.length > 0, 'batch');
  await settle();
  assert.equal(evs(a.c, 'PlayerGhost').length + evs(a.c, 'GhostActor').length, 0, 'no ghost events');
  assert.equal(server.world.ghosts.active, false, 'nothing engaged: an unphased world records nothing');
  assert.equal(orig.length, 1, 'one batch, no ghost copy');
  assert.deepEqual(orig[0]!.batch.entries.map((e) => e.ref.index), [50, 51]);
  assert.equal(orig[0]!.batch.epoch, epoch);
});
