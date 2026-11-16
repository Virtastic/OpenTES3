// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// WHAT THE SERVER CAN ACTUALLY ENFORCE ABOUT COMBAT.
//
// It cannot compute damage: armour, resistances and difficulty all live in game data the
// server process does not load, which is why the VICTIM's client applies the hit. So the
// attacker declares rather than authors — and what the server can bound is the shape (already
// capped by maxHitDamage), the RATE, and the PROXIMITY.
//
// Both of those were missing. maxHitDamage refuses one absurd blow but nothing stopped a
// modified client sending a capped hit every frame, which is the same kill with more messages;
// and resolveOwner checked cellsVisible for actor targets but not for player targets, so a
// player could be hit from anywhere in the world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Combat } from '../src/core/combat';
import type { Player, Roster } from '../src/core/players';

function fakePlayer(id: number, cellKey: string): Player {
  const sent: { name: string; body: unknown }[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, inWorld: true, cellKey,
    peer: { sendEvent: (name: string, body: unknown) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player): { name: string }[] =>
  (p.peer as unknown as { sent: { name: string }[] }).sent;

function harness(attackerCell: string, victimCell: string, holder = false) {
  const attacker = fakePlayer(1, attackerCell);
  const victim = fakePlayer(2, victimCell);
  const roster = { get: (id: number) => (id === 2 ? victim : undefined), interest: { near: () => undefined } } as unknown as Roster;
  const combat = new Combat({
    roster, maxHitDamage: 1000, worldPeer: () => undefined,
    // #362: a human CombatHit is relayed only while NO simulator holds the target's cell
    // (degraded mode); with a holder it is refused outright. The rate/proximity rules below
    // are about the relay, so this harness models degraded mode.
    holderOf: () => (holder ? 2 : undefined), epochOf: () => 1,
    allowPlayerHit: () => true,
    knowsSource: () => 'item' as const,
  });
  return { combat, attacker, victim };
}

const hitBody = (): Map<string, unknown> => new Map<string, unknown>([
  ['target', new Map<string, unknown>([['playerId', 2]])],
  ['damage', new Map<string, unknown>([['health', 10]])],
  ['strength', 1],
  ['sourceType', 'weapon'],
  ['successful', true],
]);

test('a hit lands when the attacker is near the victim', () => {
  const h = harness('0,0', '0,0');
  h.combat.handleEvent(h.attacker, 'CombatHit', hitBody() as never);
  assert.equal(sentOf(h.victim).filter((e) => e.name === 'CombatHit').length, 1);
});

test('a hit into a cell a simulator holds is refused: the peer resolves melee (#362)', () => {
  const h = harness('0,0', '0,0', true);
  h.combat.handleEvent(h.attacker, 'CombatHit', hitBody() as never);
  assert.equal(sentOf(h.victim).length, 0, 'a client-declared melee hit was relayed past the simulator');
});

test('a player cannot be hit from across the map', () => {
  const h = harness('0,0', '90,90');
  h.combat.handleEvent(h.attacker, 'CombatHit', hitBody() as never);
  assert.equal(sentOf(h.victim).length, 0,
    'a player was hit from a cell the attacker cannot even see');
});

test('hits are rate limited above anything a real client sends', () => {
  const h = harness('0,0', '0,0');
  for (let i = 0; i < 200; i++) h.combat.handleEvent(h.attacker, 'CombatHit', hitBody() as never);
  const landed = sentOf(h.victim).filter((e) => e.name === 'CombatHit').length;
  assert.ok(landed < 200, 'every one of 200 instant hits was relayed');
  // The burst must still be generous enough that a real flurry is never clipped.
  assert.ok(landed >= 20, `only ${landed} hits allowed; a real attack sequence would be cut off`);
});

// AREA SPELLS: one CombatSpellHit per target, budgeted per CAST (combat.ts MAX_TARGETS_PER_CAST).
function crowd(n: number) {
  const attacker = fakePlayer(1, '0,0');
  const victims = Array.from({ length: n }, (_, i) => fakePlayer(i + 2, '0,0'));
  const roster = { get: (id: number) => victims.find((v) => v.id === id), inWorld: () => [attacker, ...victims], interest: { near: () => undefined } } as unknown as Roster;
  const combat = new Combat({
    roster, maxHitDamage: 1000, worldPeer: () => undefined,
    holderOf: () => undefined, epochOf: () => 1,
    allowPlayerHit: () => true,
    knowsSource: () => 'spell' as const,
  });
  return { combat, attacker, victims };
}
const spellBody = (victimId: number): Map<string, unknown> => new Map<string, unknown>([
  ['target', new Map<string, unknown>([['playerId', victimId]])],
  ['spellId', 'fireball'],
  ['casterId', 1],
  ['effects', new Map<number, unknown>([[1, new Map<string, unknown>([['id', 'firedamage'], ['magnitude', 10], ['duration', 1]])]])],
]);
const spellHits = (vs: Player[]): number => vs.reduce((n, v) => n + sentOf(v).filter((e) => e.name === 'CombatSpellHit').length, 0);
const cast = (c: ReturnType<typeof crowd>) =>
  c.combat.handleEvent(c.attacker, 'CombatCast', new Map<string, unknown>([['spellId', 'fireball'], ['casterId', 1], ['kind', 'spell']]) as never);

test('an area spell on 15 targets, three casts in a row: every hit lands (was cut at 20)', () => {
  const c = crowd(15);
  for (let k = 0; k < 3; k++) {
    cast(c);
    // a new cast stamp needs a new millisecond; the real gap between casts is ~1 s
    c.attacker.casts!.set('fireball', Date.now() - 2000 + k);
    for (const v of c.victims) c.combat.handleEvent(c.attacker, 'CombatSpellHit', spellBody(v.id) as never);
  }
  assert.equal(spellHits(c.victims), 45);
});

test('the spell budget still bounds spam: one target hit 200 times by one cast', () => {
  const c = crowd(1);
  cast(c);
  for (let i = 0; i < 200; i++) c.combat.handleEvent(c.attacker, 'CombatSpellHit', spellBody(2) as never);
  const landed = spellHits(c.victims);
  assert.ok(landed <= 21, `${landed} repeat hits of one cast on one target were relayed`);
  assert.ok(landed >= 1);
});

test('spell hits do not eat the melee budget, and melee does not eat theirs', () => {
  const c = crowd(15);
  cast(c);
  for (let i = 0; i < 40; i++) c.combat.handleEvent(c.attacker, 'CombatHit', hitBody() as never);
  for (const v of c.victims) c.combat.handleEvent(c.attacker, 'CombatSpellHit', spellBody(v.id) as never);
  assert.equal(spellHits(c.victims), 15);
});

// OT3-400 (decision OT3-423): a phase-capped viewer's hit on a ref their own world has dead is dropped.
test('a capped viewer\'s hit on an actor their world shows dead is dropped at the router', () => {
  const holder = fakePlayer(9, '0,0');
  const attacker = fakePlayer(1, '0,0');
  const hidden = new Set<string>(['n:7']);
  const roster = { get: (id: number) => (id === 9 ? holder : undefined), interest: { near: () => undefined } } as unknown as Roster;
  const combat = new Combat({
    roster, maxHitDamage: 1000, worldPeer: () => undefined, harness: true, // relay under a holder, as the browser scenarios do
    holderOf: () => 9, epochOf: () => 1, allowPlayerHit: () => true, knowsSource: () => 'item' as const,
    cappedHides: (_p, _c, refKey) => hidden.has(refKey),
  });
  const body = (net: number) => new Map<string, unknown>([
    ['target', new Map<string, unknown>([['net', net], ['cellKey', '0,0']])],
    ['damage', new Map<string, unknown>([['health', 10]])], ['strength', 1], ['sourceType', 'weapon'], ['successful', true],
  ]);
  combat.handleEvent(attacker, 'CombatHit', body(7) as never);
  assert.equal(sentOf(holder).length, 0, 'a hit on the actor the capped viewer sees dead reached the shared one');
  combat.handleEvent(attacker, 'CombatHit', body(8) as never);
  assert.equal(sentOf(holder).filter((e) => e.name === 'CombatHit').length, 1, 'a ref their world shows is still hittable');
});

test('WorldState.cappedHides: only a CAPPED viewer, only a ref their own facts have dead or disabled', async () => {
  const { WorldState } = await import('../src/core/worldstate');
  const facts: Record<string, { t: string }> = { 'n:1': { t: 'dead' }, 'n:2': { t: 'disabled' }, 'n:3': { t: 'enabled' } };
  const self = (capped: boolean, key: string | undefined) => ({
    phaseCapped: () => capped, viewerPhaseKey: () => key, factsFor: () => facts,
  });
  const call = (ctx: object, p: unknown, ref: string) => (WorldState.prototype.cappedHides as unknown as (this: object, p: unknown, c: string, r: string) => boolean).call(ctx, p, '0,0', ref);
  const human = { system: false };
  assert.equal(call(self(true, 'k'), human, 'n:1'), true);
  assert.equal(call(self(true, 'k'), human, 'n:2'), true);
  assert.equal(call(self(true, 'k'), human, 'n:3'), false, 'enabled for them');
  assert.equal(call(self(true, 'k'), human, 'n:9'), false, 'no fact');
  assert.equal(call(self(false, 'k'), human, 'n:1'), false, 'not capped: the peer already holds their key');
  assert.equal(call(self(true, undefined), human, 'n:1'), false, 'base viewer');
  assert.equal(call(self(true, 'k'), { system: true }, 'n:1'), false, 'the peer');
});
