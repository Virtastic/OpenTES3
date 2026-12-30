// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-715: a forced greeting from an actor someone fought reaches only its fighters. The peer
// names who landed blows on a scripted actor (ActorFought); every human who sees the cell is told
// whether it is one of them (ForcedGreeting {mine}), live and again with the cell state when they
// arrive later; a non-fighter's engine blocks the actor's ForceGreeting (dandrasScript's deathbed
// greeting and its Journal TR_DBHunt 100 never run on a bystander).

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { Quests } from '../src/core/quests';
import { GreetOwners } from '../src/core/greetowners';
import type { Player, Roster } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const DANDRAS = { __refnum: { index: 4242, contentFile: 2 } };

type Sent = { name: string; body: Record<string, unknown> };
function fake(id: number, cellKey: string, system = false): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, charId: `p${id}`, inWorld: true, cellKey, system,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player, name: string) =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === name).map((e) => e.body);
const ev = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;

function rig(variantRoute?: (p: Player, cellKey: string, refKey: string) => string | undefined) {
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const peerP = fake(99, '0,0', true);
  const a = fake(1, '0,0'), b = fake(2, '0,0'), far = fake(3, '30,30');
  for (const p of [peerP, a, b, far]) players.set(p.id, p);
  const q = new Quests({ roster, ...(variantRoute ? { variantRoute } : {}) } as unknown as ConstructorParameters<typeof Quests>[0]);
  return { q, players, peerP, a, b, far };
}

test('the fighter is told the greeting is theirs, a bystander in the room that it is not, nobody afar', () => {
  const { q, peerP, a, b, far } = rig();
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 1 }));
  assert.deepEqual(sentOf(a, 'ForcedGreeting'), [{ ref: DANDRAS, cellKey: '0,0', mine: true }]);
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [{ ref: DANDRAS, cellKey: '0,0', mine: false }]);
  assert.deepEqual(sentOf(far, 'ForcedGreeting'), []);
  assert.deepEqual(sentOf(peerP, 'ForcedGreeting'), [], 'never to the peer');
  // The same fighter again (the next minute's report): nothing changed, nothing sent.
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 1 }));
  assert.equal(sentOf(a, 'ForcedGreeting').length, 1);
  assert.equal(sentOf(b, 'ForcedGreeting').length, 1);
  // B joins the fight (or plays the beat later): B's own greeting is free again.
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 2 }));
  assert.deepEqual(sentOf(b, 'ForcedGreeting').at(-1), { ref: DANDRAS, cellKey: '0,0', mine: true });
  assert.deepEqual(sentOf(a, 'ForcedGreeting').at(-1), { ref: DANDRAS, cellKey: '0,0', mine: true });
});

test('only the peer reports a fight, and only for a human it can name', () => {
  const { q, players, peerP, a, b } = rig();
  q.handleEvent(a, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 1 })); // a human cannot
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 77 })); // gone
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0' })); // nobody named
  q.handleEvent(peerP, 'ActorFought', ev({ cellKey: '0,0', by: 1 })); // no actor
  const bot = fake(5, '0,0');
  (bot as { bot?: boolean }).bot = true;
  players.set(5, bot);
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 5 })); // a soak bot
  assert.deepEqual(sentOf(a, 'ForcedGreeting'), []);
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), []);
  assert.equal(q.greetOwners.size, 0);
});

test('a player arriving later is told with the cell state; a spell caster is a fighter; the memory lapses', () => {
  const { q, peerP, a, b, far } = rig();
  const t0 = 1_000_000;
  // A's relayed spell (combat.ts actorHit -> noteFought) on the other actor in the room.
  const KARROD = { kind: 'ref' as const, index: 77, contentFile: 2, key: 'c:77:2' };
  q.noteFought(a, '0,0', KARROD, undefined, t0);
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [{ ref: { __refnum: { index: 77, contentFile: 2 } }, cellKey: '0,0', mine: false }]);
  // FAR walks in: the replay after its cell state says the same.
  (far as { cellKey: string }).cellKey = '0,0';
  q.replayForcedGreetings(far, '0,0', t0 + 60_000);
  assert.deepEqual(sentOf(far, 'ForcedGreeting'), [{ ref: { __refnum: { index: 77, contentFile: 2 } }, cellKey: '0,0', mine: false }]);
  q.replayForcedGreetings(a, '0,0', t0 + 60_000);
  assert.equal(sentOf(a, 'ForcedGreeting').at(-1)?.mine, true);
  q.replayForcedGreetings(peerP, '0,0', t0 + 60_000);
  assert.deepEqual(sentOf(peerP, 'ForcedGreeting'), []);
  // Past MEMORY_MS after the last blow the fight is forgotten: an arrival is told nothing.
  const n = sentOf(far, 'ForcedGreeting').length;
  q.replayForcedGreetings(far, '0,0', t0 + GreetOwners.MEMORY_MS + 1);
  assert.equal(sentOf(far, 'ForcedGreeting').length, n);
  assert.equal(q.greetOwners.size, 0);
  // A forgotten fighter fighting again is news again.
  q.noteFought(a, '0,0', KARROD, undefined, t0 + GreetOwners.MEMORY_MS + 2);
  assert.equal(sentOf(far, 'ForcedGreeting').length, n + 1);
});

test('a fork\'s variant is told only to the players routed to that phase', () => {
  const routes = new Map<number, string | undefined>([[1, 'ph:a'], [2, undefined]]);
  const { q, peerP, a, b } = rig((p) => routes.get(p.id));
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', vphase: 'ph:a', by: 1 }));
  assert.deepEqual(sentOf(a, 'ForcedGreeting'), [{ ref: DANDRAS, cellKey: '0,0', mine: true }]);
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [], 'B sees the original, which nobody fought');
  q.replayForcedGreetings(b, '0,0');
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), []);
});

test('GreetOwners: an actor nobody fought is anyone\'s; owners are capped, rows are bounded', () => {
  assert.equal(GreetOwners.mine({ cellKey: 'x', ref: { kind: 'net', netId: 1, key: 'n:1' }, owners: new Map() }, 'c1'), true);
  const g = new GreetOwners();
  const ref = { kind: 'net' as const, netId: 9, key: 'n:9' };
  for (let i = 0; i < GreetOwners.MAX_OWNERS + 5; i++) g.note('0,0', ref, undefined, `c${i}`, 1000 + i);
  const [row] = g.rowsIn('0,0', 2000);
  assert.equal(row!.owners.size, GreetOwners.MAX_OWNERS);
  assert.ok(!row!.owners.has('c0') && row!.owners.has(`c${GreetOwners.MAX_OWNERS + 4}`), 'the oldest fighter goes first');
  const prev = GreetOwners.MAX_ROWS;
  GreetOwners.MAX_ROWS = 4;
  try {
    const h = new GreetOwners();
    for (let i = 0; i < 10; i++) h.note('0,0', { kind: 'net', netId: 100 + i, key: `n:${100 + i}` }, undefined, 'c', 5000);
    assert.equal(h.size, 4);
  } finally { GreetOwners.MAX_ROWS = prev; }
});

test('on the wire: the peer\'s ActorFought reaches the clients in the room, and an arrival gets it with the cell state', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('PlayerCellChange');
  const join = async (name: string, cellKey: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('JournalSync');
    c.sendCellChange(cellKey, 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === cellKey);
    return c;
  };
  const fighter = await join('Fighter', '0,0');
  const watcher = await join('Watcher', '0,0');
  const late = await join('Late', '30,30');
  peer.sendEvent('ActorFought', { ref: DANDRAS, cellKey: '0,0', by: fighter.playerId! });
  assert.deepEqual((await fighter.waitEvent('ForcedGreeting')).value, { ref: DANDRAS, cellKey: '0,0', mine: true });
  assert.deepEqual((await watcher.waitEvent('ForcedGreeting')).value, { ref: DANDRAS, cellKey: '0,0', mine: false });
  late.sendCellChange('0,0', 0, 0, 0);
  assert.deepEqual((await late.waitEvent('ForcedGreeting')).value, { ref: DANDRAS, cellKey: '0,0', mine: false });
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ForcedGreeting').length, 0);
});

// OT3-715 (s718 on a8e57a07): A's Almalexia is an `enabled`-fact ref in A's phase (no fork, so the
// peer's report names no vphase); B's world does not hold her. B was told {mine:false} 77 ms after
// A's first blow and B's own Sotha_Alma was held as a bystander's for 6 h. A viewer whose world
// does not hold the actor is no bystander: neither the live send nor the replay reaches them. A
// shared copy (present for everyone) is unchanged.
test('OT3-715: a viewer whose world does not hold the fought actor is not told; a shared copy still is', () => {
  const ALMA = { __refnum: { index: 14405, contentFile: 2 } };
  const { q, peerP, a, b } = rig();
  (q as unknown as { ctx: Record<string, unknown> }).ctx.refPresentFor = (p: Player, _ck: string, refKey: string) =>
    !(refKey === 'c:14405:2' && p.id === 2); // A's enabled-fact copy: absent from B's world
  q.handleEvent(peerP, 'ActorFought', ev({ ref: ALMA, cellKey: '0,0', by: 1 }));
  assert.deepEqual(sentOf(a, 'ForcedGreeting'), [{ ref: ALMA, cellKey: '0,0', mine: true }], 'the fighter is told');
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [], 'B, whose world does not hold her, is not held as a bystander');
  q.replayForcedGreetings(b, '0,0');
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [], 'nor on arrival');
  // Dandras, a shared copy, stands in B's world: B is still a bystander of A's fight.
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 1 }));
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [{ ref: DANDRAS, cellKey: '0,0', mine: false }]);
});

// OT3-803 (s718 on 31b30b2e): A fought Almalexia's quest-enabled copy in A's phase. B's own quest later
// enabled her too (B's world now holds her), and the 6 h fight record told B {mine:false}: held. A
// non-fighter in another phase is no bystander of a copy no base holds; a base copy is unchanged.
test('OT3-803: a fight on a copy no base holds is told only to its phase; a base copy still to everyone in sight', () => {
  const ALMA = { __refnum: { index: 14405, contentFile: 2 } };
  const { q, peerP, a, b } = rig();
  const ctx = (q as unknown as { ctx: Record<string, unknown> }).ctx;
  ctx.refPresentFor = () => true; // B's own enabled fact: her world holds Almalexia too
  ctx.viewerPhaseKey = (p: Player) => (p.id === 1 ? 'kA' : 'kB');
  ctx.refInBase = (_ck: string, refKey: string) => refKey !== 'c:14405:2';
  q.handleEvent(peerP, 'ActorFought', ev({ ref: ALMA, cellKey: '0,0', by: 1 }));
  assert.deepEqual(sentOf(a, 'ForcedGreeting'), [{ ref: ALMA, cellKey: '0,0', mine: true }]);
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [], 'B in another phase is not held');
  q.replayForcedGreetings(b, '0,0');
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [], 'nor on arrival');
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 1 }));
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [{ ref: DANDRAS, cellKey: '0,0', mine: false }], 'a base copy: B is a bystander');
});

// OT3-815 (s716 on 991aa2e6): A fought Barilzar while B stood in the crypt, so B was told {mine:false}
// and B's engine blocked his ForceGreeting; the block never expires on the client. His shared death
// was later forgotten (the reset: he stands again for everyone) but the 6 h record stayed and was
// replayed on every entry, so B's own greeting was refused for good. The fight is over: the record
// goes, the viewers are told the greeting is theirs again, and an arrival is told nothing.
test('OT3-815: when the fight is over the record goes and every viewer is unblocked', () => {
  const { q, peerP, a, b, far } = rig();
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 1 }));
  assert.deepEqual(sentOf(b, 'ForcedGreeting'), [{ ref: DANDRAS, cellKey: '0,0', mine: false }]);
  assert.equal(q.fightOver('0,0', 'c:4242:2'), 1);
  assert.equal(q.greetOwners.size, 0, 'the record is gone');
  assert.deepEqual(sentOf(b, 'ForcedGreeting').at(-1), { ref: DANDRAS, cellKey: '0,0', mine: true }, 'B is unblocked');
  assert.deepEqual(sentOf(a, 'ForcedGreeting').at(-1), { ref: DANDRAS, cellKey: '0,0', mine: true });
  assert.deepEqual(sentOf(far, 'ForcedGreeting'), [], 'nobody afar');
  assert.deepEqual(sentOf(peerP, 'ForcedGreeting'), [], 'never the peer');
  const nb = sentOf(b, 'ForcedGreeting').length;
  q.replayForcedGreetings(b, '0,0');
  assert.equal(sentOf(b, 'ForcedGreeting').length, nb, 'a later entry replays nothing');
  assert.equal(q.fightOver('0,0', 'c:4242:2'), 0, 'an actor nobody fought: nothing sent');
  assert.equal(sentOf(b, 'ForcedGreeting').length, nb);
});

// OT3-3268: a bystander's page plays on through a restart of the server and holds the greeting until it hears nothing more of the
// fight (finding 2003, 15 s). The new server knew of no fight, so the bystander then got the greeting of a fight they had watched.
test('OT3-3268: who fought whom is kept over a restart: the watcher is told again that the greeting is not theirs, the fighter that it is', async (t) => {
  const dir = tmpDataDir();
  const boot = async (peerName: string) => {
    const server = await startServer({
      requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
    });
    let closed = false;
    const stop = async () => { if (!closed) { closed = true; await server.flush(); await server.close(); } };
    t.after(stop);
    const peer = await TestClient.simPeer(server.port, PEER_PASS, peerName);
    t.after(() => peer.close());
    peer.sendCellChange('0,0', 0, 0, 0);
    await peer.waitEvent('PlayerCellChange');
    const join = async (name: string, existing = false) => {
      const c = await TestClient.connect(server.port);
      t.after(() => c.close());
      if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
      c.sendCellChange('0,0', 0, 0, 0);
      await c.waitEvent('WorldCellState', (v) => (v as { cellKey?: string }).cellKey === '0,0');
      return { c, id: server.roster.inWorld().find((p) => p.name === name)!.id };
    };
    return { peer, join, stop };
  };
  const one = await boot('Peer1');
  const fighter = await one.join('Fighter'), watcher = await one.join('Watcher');
  one.peer.sendEvent('ActorFought', { ref: DANDRAS, cellKey: '0,0', by: fighter.id });
  assert.deepEqual((await watcher.c.waitEvent('ForcedGreeting')).value, { ref: DANDRAS, cellKey: '0,0', mine: false });
  await one.stop();

  const two = await boot('Peer2');
  const again = await two.join('Watcher', true); // first: the fighter need not be back
  assert.deepEqual((await again.c.waitEvent('ForcedGreeting', undefined, 5000)).value, { ref: DANDRAS, cellKey: '0,0', mine: false }, 'the watcher');
  const back = await two.join('Fighter', true);
  assert.deepEqual((await back.c.waitEvent('ForcedGreeting', undefined, 5000)).value, { ref: DANDRAS, cellKey: '0,0', mine: true }, 'the fighter');
});

test('OT3-3268: the kept list: merged with a new blow, gone when the fight is over, and lapsed after six hours', () => {
  const docs: Record<string, Record<string, unknown>> = { '0,0': {} };
  const start = (): GreetOwners => {
    const g = new GreetOwners();
    g.keep = { read: (ck) => docs[ck] as never, write: (ck, rows) => { docs[ck] = JSON.parse(JSON.stringify(rows)) as Record<string, unknown>; } };
    return g;
  };
  const ref = { kind: 'ref' as const, index: 4242, contentFile: 2, key: 'c:4242:2' }, t0 = Date.now();
  const first = start();
  first.note('0,0', ref, undefined, 'a', t0);
  first.note('0,0', ref, 'ph:x', 'b', t0);
  // The next process: the first thing it hears of the cell is another blow.
  const second = start();
  const { row } = second.note('0,0', ref, undefined, 'c', t0 + 1000);
  assert.deepEqual([...row.owners.keys()], ['a', 'c']);
  assert.deepEqual(second.rowsOf('0,0', ref.key).map((r) => r.vphase ?? 'original').sort(), ['original', 'ph:x']);
  // Six hours after the last blow nobody remembers, whichever process asks.
  assert.equal(start().rowsIn('0,0', t0 + 1001 + GreetOwners.MEMORY_MS).length, 0);
  assert.equal(start().rowsIn('0,0', t0 + 2000).length, 2);
  // The fight is over: the next process does not know of it either.
  const third = start();
  assert.equal(third.forget('0,0', ref.key), 2);
  assert.equal(start().rowsIn('0,0', t0 + 2000).length, 0);
  // A cell that is not loaded is asked again later.
  const late = start(); const kept = docs['0,0']; delete docs['0,0'];
  assert.equal(late.rowsIn('0,0', t0).length, 0);
  docs['0,0'] = kept!; first.save('0,0', t0);
  assert.equal(late.rowsIn('0,0', t0).length, 2);
});

test('finding 2921: the blow that makes the striker a copy of their own leaves no fight on the one that stands for everybody', () => {
  const routes = new Map<number, string>();
  const { q, players, peerP, a, b } = rig((p) => routes.get(p.id));
  const c = fake(4, '0,0'), late = fake(5, '0,0');
  players.set(4, c);
  const last = (p: Player) => sentOf(p, 'ForcedGreeting').at(-1)?.mine;
  // A strikes Lette. B, in A's party, and C, a stranger, stand by. The blow is told first, and the copy is made of it 0.1 s later: B sees it as well.
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 1 }));
  assert.deepEqual([last(a), last(b), last(c)], [true, false, false]);
  routes.set(1, 'K'); routes.set(2, 'K');
  q.fightGoesToCopy(a, '0,0', 'c:4242:2');
  assert.deepEqual([last(a), last(b), last(c)], [true, false, true], 'B watches the copy; the one C sees has no fight, and its script runs again for C');
  q.settleGreetings();
  assert.equal(last(b), false, 'B is held for as long as B sees the copy');
  // The next blow is at the copy. A's fight is over, the copy is gone, and she lives for B.
  q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by: 1, vphase: 'K' }));
  routes.clear();
  q.settleGreetings();
  assert.equal(last(b), true, 'she stands there for B, and her own script runs for B');
  players.set(5, late);
  q.replayForcedGreetings(late, '0,0');
  assert.deepEqual(sentOf(late, 'ForcedGreeting'), [], 'whoever comes in the next six hours hears of no fight');
});

test('finding 2921: who fights the shared one still, because no copy could be made, keeps that fight', () => {
  const routes = new Map<number, string>();
  const { q, peerP, a, b } = rig((p) => routes.get(p.id));
  for (const by of [1, 2]) q.handleEvent(peerP, 'ActorFought', ev({ ref: DANDRAS, cellKey: '0,0', by }));
  routes.set(1, 'K');
  q.fightGoesToCopy(a, '0,0', 'c:4242:2');
  assert.deepEqual(q.greetOwners.rowsOf('0,0', 'c:4242:2').map((r) => [r.vphase, [...r.owners.keys()]]).sort(), [['K', ['p1']], [undefined, ['p2']]].sort());
  assert.equal(sentOf(b, 'ForcedGreeting').at(-1)!.mine, true);
  // Nobody of the copy's: nothing moves.
  q.fightGoesToCopy(b, '0,0', 'c:4242:2');
  assert.deepEqual(q.greetOwners.recentFighters('0,0', 'c:4242:2', 60_000), ['p2']);
});
