// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-517: ANOTHER PLAYER'S SHOT IN FLIGHT (CombatProjectile). It decides nothing -- the viewer's
// engine flies a cosmetic copy that can never hit -- so what the server owns is who hears it (the
// interest index's 3x3 around the shooter, humans only, never the shooter), how often (a bucket
// per shooter) and what it can carry (a known kind, a short id, a unit dir, a bounded speed, a
// launch point at the shooter, and nothing else: the body is rebuilt).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Combat } from '../src/core/combat';
import { Interest } from '../src/world/interest';
import type { Player, Roster } from '../src/core/players';

type Sent = { name: string; body: Record<string, unknown> };

function fakePlayer(id: number, cellKey: string, extra: Partial<Player> = {}): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, inWorld: true, cellKey,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
    ...extra,
  } as unknown as Player;
}
const got = (p: Player): Sent[] =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === 'CombatProjectile');

function world(players: Player[]) {
  const interest = new Interest();
  for (const p of players) interest.add(p);
  const roster = {
    interest,
    get: (id: number) => players.find((p) => p.id === id),
    inWorld: () => players,
  } as unknown as Roster;
  const combat = new Combat({
    roster, maxHitDamage: 1000, worldPeer: () => undefined,
    holderOf: () => undefined, epochOf: () => undefined,
    allowPlayerHit: () => true, knowsSource: () => 'item' as const,
  });
  return { combat, interest };
}

const shot = (over: Record<string, unknown> = {}): Map<string, unknown> => {
  const v = (x: number, y: number, z: number) => new Map<string, unknown>([['x', x], ['y', y], ['z', z]]);
  const m = new Map<string, unknown>([
    ['kind', 'arrow'], ['recordId', 'iron arrow'], ['from', v(10, 20, 30)], ['dir', v(0, 1, 0)],
    ['speed', 2500], ['casterId', 999],
  ]);
  for (const [k, x] of Object.entries(over)) {
    if (x === undefined) m.delete(k);
    else m.set(k, x && typeof x === 'object' && !(x instanceof Map) ? v((x as { x: number }).x, (x as { y: number }).y, (x as { z: number }).z) : x);
  }
  return m;
};

test('a shot reaches the humans in the 3x3 around the shooter, not the shooter, the peer or a far cell', () => {
  const shooter = fakePlayer(1, '0,0');
  const next = fakePlayer(2, '1,1'); // neighbouring exterior: in the 3x3
  const same = fakePlayer(3, '0,0');
  const far = fakePlayer(4, '5,5');
  const peer = fakePlayer(5, '0,0', { system: true });
  const inside = fakePlayer(6, 'Balmora, Guild of Mages');
  const { combat } = world([shooter, next, same, far, peer, inside]);
  combat.handleEvent(shooter, 'CombatProjectile', shot() as never);
  assert.equal(got(next).length, 1);
  assert.equal(got(same).length, 1);
  assert.equal(got(shooter).length, 0, 'no self-echo');
  assert.equal(got(far).length, 0, 'a far cell hears nothing');
  assert.equal(got(peer).length, 0, 'the sim peer has no screen');
  assert.equal(got(inside).length, 0, 'an interior is not near an exterior');
});

test('the relayed body is rebuilt: casterId is the shooter, unknown fields never travel', () => {
  const shooter = fakePlayer(1, '0,0');
  const viewer = fakePlayer(2, '0,0');
  const { combat } = world([shooter, viewer]);
  const body = shot({ junk: 'x'.repeat(200), target: 5 });
  combat.handleEvent(shooter, 'CombatProjectile', body as never);
  const [e] = got(viewer);
  assert.ok(e);
  assert.equal(e.body.casterId, 1, 'not the claimed 999');
  assert.equal(e.body.fromId, 1);
  assert.equal(e.body.kind, 'arrow');
  assert.equal(e.body.recordId, 'iron arrow');
  assert.equal(e.body.speed, 2500);
  assert.equal(e.body.junk, undefined);
  assert.equal(e.body.target, undefined);
  assert.deepEqual(Object.keys(e.body).sort(), ['casterId', 'dir', 'from', 'fromId', 'kind', 'recordId', 'speed']);
});

test('a spell bolt carries its spellId (and no recordId)', () => {
  const shooter = fakePlayer(1, '0,0');
  const viewer = fakePlayer(2, '0,0');
  const { combat } = world([shooter, viewer]);
  combat.handleEvent(shooter, 'CombatProjectile', shot({ kind: 'magic', spellId: 'fireball', speed: 1 }) as never);
  const [e] = got(viewer);
  assert.equal(e?.body.spellId, 'fireball');
  assert.equal(e?.body.recordId, undefined);
});

test('out-of-bounds shots are dropped', () => {
  const shooter = fakePlayer(1, '0,0', { pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } });
  const viewer = fakePlayer(2, '0,0');
  const { combat } = world([shooter, viewer]);
  const bad: [string, Record<string, unknown>][] = [
    ['unknown kind', { kind: 'banana' }],
    ['magic without a spellId', { kind: 'magic' }],
    ['ammo without a recordId', { recordId: undefined }],
    ['over-long id', { recordId: 'a'.repeat(65) }],
    ['not a unit dir', { dir: { x: 0, y: 5, z: 0 } }],
    ['zero dir', { dir: { x: 0, y: 0, z: 0 } }],
    ['negative speed', { speed: -1 }],
    ['absurd speed', { speed: 1e7 }],
    ['non-finite speed', { speed: Infinity }],
    ['no from', { from: undefined }],
    ['from far off the shooter', { from: { x: 5000, y: 0, z: 0 } }],
  ];
  for (const [why, over] of bad) {
    combat.handleEvent(shooter, 'CombatProjectile', shot(over) as never);
    assert.equal(got(viewer).length, 0, why);
  }
  // The same shot from the shooter's hand passes (from 10,20,30 is within reach of 0,0,0).
  combat.handleEvent(shooter, 'CombatProjectile', shot() as never);
  assert.equal(got(viewer).length, 1);
});

test('a shooter is rate-limited: a burst of 8, then about 4 a second', () => {
  const shooter = fakePlayer(1, '0,0');
  const other = fakePlayer(3, '0,0');
  const viewer = fakePlayer(2, '0,0');
  const { combat } = world([shooter, other, viewer]);
  for (let i = 0; i < 30; i++) combat.handleEvent(shooter, 'CombatProjectile', shot() as never);
  const n = got(viewer).length;
  assert.ok(n >= 8 && n <= 9, `burst passed ${n}`);
  // Per shooter: another player's shots are not starved by the flood.
  combat.handleEvent(other, 'CombatProjectile', shot() as never);
  assert.equal(got(viewer).length, n + 1);
});

test('a sim peer sending one is ignored', () => {
  const peer = fakePlayer(5, '0,0', { system: true });
  const viewer = fakePlayer(2, '0,0');
  const { combat } = world([peer, viewer]);
  combat.handleEvent(peer, 'CombatProjectile', shot() as never);
  assert.equal(got(viewer).length, 0);
});

test('a shooter who moved is heard by the 3x3 around the NEW cell (the index follows cellKey writes)', () => {
  const shooter = fakePlayer(1, '0,0');
  const viewer = fakePlayer(2, '9,9');
  const { combat, interest } = world([shooter, viewer]);
  combat.handleEvent(shooter, 'CombatProjectile', shot() as never);
  assert.equal(got(viewer).length, 0);
  shooter.cellKey = '8,8';
  interest.moved(shooter, '8,8');
  combat.handleEvent(shooter, 'CombatProjectile', shot() as never);
  assert.equal(got(viewer).length, 1);
});
