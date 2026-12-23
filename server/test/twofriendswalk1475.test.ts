// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1475: TWO FRIENDS WALK ONE URYN MAREN. colonyUryn (CO_6a) runs on each friend's page: ten AiTravel legs, each
// waiting for GetAiPackageDone. A party has one copy of him, so of every leg the first order is sent on and the friend's, a moment
// later, is a repeat. Each script must hear of each arrival once: not before he is there (the arrival of the leg before), and always.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questWorld, CELL, R, evs, settle, type Body } from './questmpworld';

const URYN = 200, LEGS = 10;

async function colony(t: test.TestContext) {
  const w = await questWorld(t, { [URYN]: 'uryn maren' }, {
    config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  w.server.world.acceptScriptOrders = true;
  const a = await w.join('Ana'), b = await w.join('Bo');
  await w.party(a, b);
  type Who = typeof a;
  const orders = () => evs(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai');
  /** The friend's script gives leg `leg`. */
  const order = (p: Who, leg: number) => p.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(URYN), script: 'colonyuryn',
    args: { package: 'travel', x: 1000 + leg * 300, y: 2000 + leg * 100, z: 100, order: true } as never });
  const told = (p: Who) => evs(p.c, 'ActorAI').filter((e) => e['done'] === true).length;
  /** Leg `leg`, ordered by `first` and at once by the friend: one order for one body, and nobody hears "arrived" yet. */
  const leg = async (n: number, first: Who, second?: Who): Promise<Body> => {
    const sent = orders().length, before = [told(a), told(b)];
    order(first, n);
    await w.peer.waitUntil(() => orders().length === sent + 1, `leg ${n} reaches the simulator`, 4000);
    if (second) order(second, n);
    await settle(80);
    assert.equal(orders().length, sent + 1, `leg ${n}: one body, one order`);
    assert.deepEqual([told(a), told(b)], before, `leg ${n}: he is on his way, neither Ana nor Bo hears that he is there`);
    return orders().at(-1)!;
  };
  const arrive = (o: Body) => w.peer.sendEvent('ActorAI', { cellKey: CELL, epoch: w.epoch, ref: o['ref'] as never, done: true, ...(o['vphase'] ? { vphase: o['vphase'] as string } : {}) });
  /** He is there: each of `who` hears it, once. */
  const there = async (n: number, o: Body, who: Who[]): Promise<void> => {
    const before = who.map(told);
    arrive(o);
    for (const [i, p] of who.entries()) await p.c.waitUntil(() => told(p) > before[i]!, `leg ${n}: ${p.name} hears that he is there`, 4000);
    await settle(50);
    assert.deepEqual(who.map(told), before.map((x) => x + 1), `leg ${n}: once each`);
  };
  return { ...w, a, b, order, orders, told, leg, arrive, there };
}

test('finding 1475: ten legs with a friend, the same one ordering first each time', async (t) => {
  const h = await colony(t);
  const bodies = new Set<unknown>();
  for (let n = 0; n < LEGS; n++) {
    const o = await h.leg(n, h.a, h.b);
    bodies.add(o['vphase']);
    await h.there(n, o, [h.a, h.b]);
  }
  assert.equal(bodies.size, 1, 'one Uryn all the way');
  assert.ok(![...bodies].includes(undefined), 'and it is the party\'s own');
});

test('finding 1475: ten legs with a friend, taking turns at ordering first', async (t) => {
  const h = await colony(t);
  for (let n = 0; n < LEGS; n++) {
    const o = n % 2 ? await h.leg(n, h.b, h.a) : await h.leg(n, h.a, h.b);
    await h.there(n, o, [h.a, h.b]);
  }
});

test('finding 1475: one friend goes through a door in the middle and misses an arrival: told when back, and the next leg is not', async (t) => {
  const h = await colony(t);
  for (let n = 0; n < 3; n++) await h.there(n, await h.leg(n, h.a, h.b), [h.a, h.b]);
  const o = await h.leg(3, h.a, h.b);
  h.b.c.sendCellChange('30,30', 246_000, 246_000, 0);
  await settle(200);
  const before = h.told(h.b);
  await h.there(3, o, [h.a]);
  // Ana's script goes on; Bo's stands still, for he is not in the cell.
  const next = await h.leg(4, h.a);
  assert.equal(h.told(h.b), before);
  h.b.c.sendCellChange(CELL, 100, 100, 0);
  await h.b.c.waitUntil(() => h.told(h.b) === before + 1, 'leg 3 is over, Bo hears it when he is back', 4000);
  // Now Bo's script gives leg 4, on which Uryn is walking already.
  h.order(h.b, 4);
  await settle(300);
  assert.equal(h.told(h.b), before + 1, 'leg 4: he is still on his way');
  await h.there(4, next, [h.a, h.b]);
  for (let n = 5; n < LEGS; n++) await h.there(n, await h.leg(n, h.b, h.a), [h.a, h.b]);
});
