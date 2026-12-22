// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1400 (docs/sp-with-friends/1400-the-ninth-watcher.md): a cell keeps eight walking copies of quest NPCs. The ninth
// player to watch Fargoth pulled the one everybody shares about, as before finding 1360. Real server, scripted sim peer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WalkQueue } from '../src/core/walkqueue';
import { questWorld, CELL, R, evs, settle, type Body } from './questmpworld';

const FARGOTH = 200, HUNTER = 201;
const LEGS = [[5000, 5000], [5200, 5200], [4300, 4700]].map(([x, y]) => ({ x: x!, y: y!, z: 0 }));

async function town(t: test.TestContext) {
  const w = await questWorld(t, { [FARGOTH]: 'fargoth', [HUNTER]: 'skaal_hunter' }, {
    config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  w.server.world.acceptScriptOrders = true;
  type Who = Awaited<ReturnType<typeof w.join>>;
  const order = (p: Who, args: Body) => p.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(FARGOTH), script: 'lookoutscript', args: { ...args, order: true } as never });
  const orders = (p?: Who) => evs(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai' && (p === undefined || o['by'] === p.id));
  const arrive = (o: Body) => w.peer.sendEvent('ActorAI', { cellKey: CELL, epoch: w.epoch, ref: o['ref'] as never, done: true, ...(o['vphase'] ? { vphase: o['vphase'] as string } : {}) });
  const told = (p: Who) => evs(p.c, 'ActorAI').filter((e) => e['done'] === true).length;
  return { ...w, order, orders, arrive, told };
}
const limits = (t: test.TestContext, wait: number, skip: number) => {
  const was = [WalkQueue.MAX_WAIT_MS, WalkQueue.SKIP_WAIT_MS];
  [WalkQueue.MAX_WAIT_MS, WalkQueue.SKIP_WAIT_MS] = [wait, skip];
  t.after(() => { [WalkQueue.MAX_WAIT_MS, WalkQueue.SKIP_WAIT_MS] = was as [number, number]; });
};

test('finding 1400: twelve watch Fargoth at once: everybody sees one of their own go the whole way, and the shared one never moves', async (t) => {
  const h = await town(t);
  const { walkTimes } = await import('../src/phase/fork');
  const was = { ...walkTimes }; walkTimes.homeMs = 300; t.after(() => Object.assign(walkTimes, was)); // a finished walk's grace
  const ps: Awaited<ReturnType<typeof h.join>>[] = [];
  for (let i = 0; i < 12; i++) ps.push(await h.join(`Watcher${i}`));
  // Each script by itself, as the page runs it: a leg, the arrival, the next one, and home to wander about.
  await Promise.all(ps.map(async (p) => {
    for (const [i, leg] of LEGS.entries()) {
      const had = h.told(p), sent = () => h.orders(p).filter((o) => (o['args'] as Body)['package'] === 'travel').length;
      h.order(p, { package: 'travel', ...leg });
      await h.peer.waitUntil(() => sent() === i + 1, `${p.name} leg ${i}`, 60_000);
      h.arrive(h.orders(p).filter((o) => (o['args'] as Body)['package'] === 'travel').at(-1)!);
      await p.c.waitUntil(() => h.told(p) > had, `${p.name} hears of the arrival`, 20_000);
      h.order(p, i === LEGS.length - 1 ? { package: 'wander', range: 512, duration: 0 } : { package: 'wander', range: 0, duration: 0 });
      await settle(20);
    }
  }));
  await settle(200);
  const all = h.orders();
  assert.equal(all.filter((o) => o['vphase'] === undefined).length, 0, 'orders to the one everybody shares');
  for (const p of ps) assert.equal(new Set(h.orders(p).map((o) => o['vphase'])).size, 1, `${p.name}: one Fargoth all the way`);
});

test('finding 1400: no place comes free: the script is told after a while and goes on, also over a reload; the shared one stays', async (t) => {
  limits(t, 3_000, 200);
  const h = await town(t);
  const ps: Awaited<ReturnType<typeof h.join>>[] = [];
  for (let i = 0; i < 10; i++) ps.push(await h.join(`Watcher${i}`));
  for (const p of ps.slice(0, 8)) { h.order(p, { package: 'travel', ...LEGS[0]! }); await h.peer.waitUntil(() => h.orders(p).length > 0, `${p.name} walks`, 10_000); }
  const [late, gone] = [ps[8]!, ps[9]!];
  h.order(late, { package: 'travel', ...LEGS[0]! });
  h.order(gone, { package: 'travel', ...LEGS[0]! });
  await settle(300);
  gone.c.close();
  await late.c.waitUntil(() => h.told(late) === 1, 'the script goes on', 20_000);
  h.order(late, { package: 'wander', range: 0, duration: 0 });
  await settle(100);
  h.order(late, { package: 'travel', ...LEGS[1]! });
  await late.c.waitUntil(() => h.told(late) === 2, 'and on', 20_000);
  const back = await h.join('Watcher9', true);
  await back.c.waitUntil(() => h.told(back) > 0, 'so does the one who was away', 20_000);
  assert.equal(h.orders().filter((o) => o['vphase'] === undefined).length, 0, 'orders to the one everybody shares');
  assert.equal(await h.blow(await h.join('Fighter'), HUNTER), 'forked', 'fights have room');
});

test('finding 1400: the quest is finished while the walk still waits: the last line ends it, and he goes nowhere', async (t) => {
  const h = await town(t);
  const ps: Awaited<ReturnType<typeof h.join>>[] = [];
  for (let i = 0; i < 9; i++) ps.push(await h.join(`Watcher${i}`));
  for (const [i, p] of ps.entries()) { h.order(p, { package: 'travel', ...LEGS[0]! }); if (i < 8) await h.peer.waitUntil(() => h.orders(p).length > 0, `${p.name} walks`, 10_000); }
  await ps[8]!.c.waitUntil(() => h.server.world.walkQueue.size === 1, 'the ninth waits', 10_000);
  h.order(ps[8]!, { package: 'wander', range: 512, duration: 0 });
  await ps[8]!.c.waitUntil(() => h.server.world.walkQueue.size === 0, 'no more', 10_000);
  ps[0]!.c.close();
  await settle(4_500);
  assert.equal(h.orders(ps[8]!).length, 0);
});

test('finding 1400: a line of dialogue waits for a place too', async (t) => {
  const h = await town(t);
  const ps: Awaited<ReturnType<typeof h.join>>[] = [];
  for (let i = 0; i < 9; i++) ps.push(await h.join(`Reader${i}`));
  const go = () => evs(h.peer, 'ActorAI').filter((e) => e['travel']);
  for (const [i, p] of ps.entries()) {
    p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(FARGOTH), travel: { x: 5000, y: 5000, z: 0 } });
    if (i < 8) await h.peer.waitUntil(() => go().length === i + 1, `${p.name}'s walks`, 10_000);
  }
  await settle(2_500);
  assert.equal(go().length, 8);
  ps[0]!.c.close();
  await h.peer.waitUntil(() => go().length === 9, 'the ninth\'s, when one of them has left', 20_000);
  assert.ok(go().every((e) => e['vphase'] !== undefined));
});
