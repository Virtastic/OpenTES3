// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3520 (finding 2602): a duel outlasts a short drop. On the code before it the module has no suspend, and on the
// server the duel is over the moment the line drops.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { PvpConsent, DUEL_MAX_MS } from '../src/core/pvp-consent';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const GRACE = 30_000;

function duel() {
  let now = 1_000_000, changes = 0;
  const told: string[] = [], blocked = { on: false }, timers: { at: number; fn: () => void }[] = [], dead = new Set<number>();
  const mk = (id: number, name: string): Player => ({ id, name, charId: name.toLowerCase(), accountKey: name, cellKey: 'Balmora, Eight Plates', inWorld: true }) as unknown as Player;
  const ps = new Map<number, Player>([[1, mk(1, 'Alice')], [2, mk(2, 'Bob')], [3, mk(3, 'Carl')]]);
  const c = new PvpConsent({
    findByName: (n) => [...ps.values()].find((p) => p.name === n), byId: (id) => ps.get(id),
    tell: (p, t) => void told.push(`${p.name}: ${t.text}`), now: () => now, changed: () => { changes++; }, dead: (id) => dead.has(id), blocked: () => blocked.on,
    awayGraceMs: GRACE, later: (ms, fn) => { const x = { at: now + ms, fn }; timers.push(x); return () => { x.at = Infinity; }; },
  });
  const ask = (from: number, name: string) => c.handleEvent(ps.get(from)!, 'DuelRequest', new Map([['name', name]]) as never);
  const tick = (ms: number) => { now += ms; for (const x of timers) if (x.at <= now) { x.at = Infinity; x.fn(); } };
  /** The line of `id` drops, and its number may go to somebody else. */
  const drop = (id: number) => { const p = ps.get(id)!; c.suspend(p); ps.delete(id); return p; };
  const back = (p: Player, id: number, fell = false) => { const q = { ...p, id } as Player; ps.set(id, q); c.rejoin(q, fell); return q; };
  const heard = () => told.splice(0);
  ask(1, 'Bob'); ask(2, 'Alice');
  assert.equal(c.consent(1, 2), 'duel');
  heard();
  return { c, ps, ask, tick, drop, back, heard, dead, blocked, mk, changes: () => changes };
}

test('2602: back within the grace the duel goes on under the new number, and nothing is said', () => {
  const r = duel();
  const was = r.changes(), bob = r.drop(2);
  assert.ok(r.changes() > was, 'the simulator hears that it is off');
  r.ps.set(2, r.mk(2, 'Dora')); // the number is handed on
  assert.equal(r.c.consent(1, 2), undefined, 'nobody inherits a duel');
  assert.equal(r.c.inDuel(2), false);
  assert.equal(r.c.inDuel(1), true, 'no way out of it meanwhile');
  assert.equal(r.c.duelWith(1), undefined);
  assert.deepEqual(r.heard(), []);
  r.tick(20_000);
  r.back(bob, 7);
  assert.equal(r.c.consent(1, 7), 'duel');
  assert.equal(r.c.consent(7, 1), 'duel');
  assert.deepEqual(r.heard(), [], 'no line in the chat for it');
  r.tick(GRACE); // the old timer is dead
  assert.equal(r.c.consent(1, 7), 'duel');
  assert.equal(r.c.diedInDuel(7), true);
  assert.ok(r.heard().some((l) => /Alice won the duel/.test(l)));
});

test('2602: too late: it ends as when somebody leaves, once for each, and the other is free again', () => {
  const r = duel();
  const bob = r.drop(2);
  r.ask(1, 'Carl');
  assert.ok(r.heard().some((l) => /already in a duel/.test(l)), 'held is held');
  r.tick(GRACE);
  assert.deepEqual(r.heard(), ['Alice: Bob left; the duel is over.']);
  assert.equal(r.c.inDuel(1), false);
  const again = r.back(bob, 7);
  assert.deepEqual(r.heard(), ['Bob: Bob left; the duel is over.']);
  assert.equal(r.c.consent(1, 7), undefined);
  r.c.rejoin(again);
  assert.deepEqual(r.heard(), [], 'said once');
});

test('2602: both drop: it waits for both, from the first drop', () => {
  const r = duel();
  const bob = r.drop(2);
  r.tick(10_000);
  const alice = r.drop(1);
  r.back(bob, 7);
  assert.deepEqual(r.heard(), []);
  r.back(alice, 8);
  assert.equal(r.c.consent(7, 8), 'duel');
  assert.deepEqual(r.heard(), []);
  const late = duel();
  const b = late.drop(2);
  late.tick(20_000);
  late.drop(1);
  late.tick(10_000);
  late.back(b, 7);
  assert.equal(late.heard().length, 1);
  assert.equal(late.c.inDuel(7), false);
});

test('2602: a death meanwhile decides it, whoever fell', () => {
  const r = duel();
  const bob = r.drop(2);
  assert.equal(r.c.diedInDuel(1), true, 'a duel death, as before the drop');
  assert.deepEqual(r.heard(), ['Alice: Bob won the duel against Alice.']);
  r.back(bob, 7);
  assert.deepEqual(r.heard(), ['Bob: Bob won the duel against Alice.']);
  assert.equal(r.c.inDuel(7), false);
  const d = duel();
  const b = d.drop(2);
  d.dead.add(7);
  d.back(b, 7);
  assert.equal(d.c.consent(1, 7), undefined);
  assert.equal(d.c.diedInDuel(7), true, 'the respawn asks');
  assert.equal(d.heard().filter((l) => /Alice won/.test(l)).length, 2);
});

test('2602: whoever fell on the dead line has lost, also where the respawn does not wait', () => {
  const r = duel();
  const bob = r.drop(2);
  r.back(bob, 7, true); // the simulator saw the death, it is told at the join, and the body is up again already
  assert.equal(r.c.consent(1, 7), undefined);
  assert.equal(r.heard().filter((l) => /Alice won the duel/.test(l)).length, 2);
});

test('2602: a block made while it waits ends it: it does not go on over it', () => {
  const r = duel();
  const bob = r.drop(2);
  r.blocked.on = true; // OT3-3807: at once for two who are here; the other one is away
  r.back(bob, 7);
  assert.equal(r.c.consent(1, 7), undefined);
  assert.equal(r.c.inDuel(1), false);
  assert.equal(r.heard().filter((l) => /duel is over/.test(l)).length, 2);
});

test('2602: leaving on purpose, a moderator and the ten minutes end it as before', () => {
  for (const how of ['the one here leaves', 'staff'] as const) {
    const r = duel();
    const bob = r.drop(2), alice = r.ps.get(1)!;
    if (how === 'staff') assert.deepEqual(r.c.staffEnd(alice), { duel: true, flag: false }); else r.c.end(alice);
    r.heard();
    r.back(bob, 7);
    assert.deepEqual(r.heard(), ['Bob: Alice left; the duel is over.'], how);
    assert.equal(r.c.consent(1, 7), undefined);
  }
  const r = duel();
  r.tick(DUEL_MAX_MS - 5_000);
  const bob = r.drop(2);
  r.tick(6_000);
  r.back(bob, 7);
  assert.equal(r.c.consent(1, 7), undefined, 'its own time ran on');
  assert.deepEqual(r.heard(), []);
  r.ask(1, 'Bob'); r.ask(7, 'Alice');
  assert.equal(r.c.consent(1, 7), 'duel', 'and they may begin anew');
});

test('2602: a held duel whose ten minutes are over does not stand in the way of the next one, nor of its end', () => {
  const r = duel(), alice = r.ps.get(1)!;
  r.tick(DUEL_MAX_MS - 5_000);
  r.drop(2);
  r.tick(6_000); // over by the clock; the grace of the drop is not
  r.ask(1, 'Carl'); r.ask(3, 'Alice');
  assert.equal(r.c.consent(1, 3), 'duel');
  r.heard();
  r.drop(1);
  r.ps.set(1, r.mk(1, 'Dora')); // the number is handed on
  assert.equal(r.c.consent(1, 3), undefined, 'nobody inherits it');
  assert.equal(r.c.consent(3, 1), undefined);
  r.tick(26_000); // the first timer: it is not the new duel's
  r.back(alice, 8);
  assert.equal(r.c.consent(8, 3), 'duel');
  assert.deepEqual(r.heard(), []);
});

test('2602: back before the server noticed: the old session\'s late end takes nothing with it', () => {
  const r = duel();
  const old = r.ps.get(2)!;
  const now = { ...old, id: 7 } as Player;
  r.ps.set(7, now);
  r.c.rejoin(now);
  assert.equal(r.c.consent(1, 7), 'duel');
  r.c.suspend(old);
  r.c.end(old);
  assert.equal(r.c.consent(1, 7), 'duel');
  assert.equal(r.c.consent(1, 2), undefined);
});

for (const left of [false, true]) {
  test(`2602: on the server: ${left ? 'who leaves with the menu ends it at once' : 'a dropped line does not end the duel'}`, async (t) => {
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 16 } } });
    t.after(() => server.close());
    const enter = async (name: string, again = false) => {
      const c = await TestClient.connect(server.port);
      t.after(() => c.close());
      const id = again ? Number((await c.joinExisting(name))['playerId']) : (await c.joinAsNew(name)).playerId;
      await c.waitEvent('PlayerList');
      c.sendCellChange('0,0', 10, 20, 30);
      await c.waitUntil(() => server.roster.get(id)?.cellKey === '0,0', `${name} stands there`);
      return { c, id };
    };
    const said = (c: TestClient, what: RegExp) => c.waitEvent('ChatMessage', (v) => what.test(JSON.stringify(v)), 5000);
    const a = await enter('Alma'), b = await enter('Berel');
    await new Promise((r) => setTimeout(r, 3500)); // past the arrival grace (busy.ts)
    a.c.sendEvent('DuelRequest', { name: 'Berel' });
    await said(b.c, /challenges you/);
    b.c.sendEvent('DuelRequest', { name: 'Alma' });
    await said(a.c, /begins/);
    if (left) b.c.sendEvent('PlayerLeaving', {});
    b.c.close(); await b.c.closed;
    if (left) { await said(a.c, /duel is over/); return; }
    const again = await enter('Berel', true);
    const duels = (server.roster.get(a.id)!.peer as unknown as { ctx: { pvpConsent: PvpConsent } }).ctx.pvpConsent;
    await a.c.waitUntil(() => duels.duelWith(a.id) === again.id && duels.duelWith(again.id) === a.id, 'the duel goes on');
    await new Promise((r) => setTimeout(r, 300));
    for (const c of [a.c, again.c]) assert.ok(!c.inbox.events.some((e) => e.name === 'ChatMessage' && /duel is over|goes on/.test(JSON.stringify(e.value))), 'and nothing is said');
  });
}
