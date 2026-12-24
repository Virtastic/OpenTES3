// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1361, second part: FARGOTH STOPPED AT THE SHORE. At each of his seven places lookoutScript says `AiWander 0` in
// every frame for three seconds, then AiTravel once. The page puts the place he stands at into the wander, and while he takes his
// last steps on the screen that place is another one in each frame: 4 to 17 "new" orders a stop. They used up the thirty orders a
// minute, the walk after them was dropped, and the script waited for good. Bursts and times: s2156 on 65b8c54f, 24 December 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ScriptOrders, argSig, type ScriptOrderDeps } from '../src/core/scriptorders';
import type { Player } from '../src/core/players';
import type { JsLike } from '../src/proto/lser';
import { questWorld, CELL, R, evs, settle, type Body } from './questmpworld';

type Args = Record<string, JsLike>;
const FARGOTH = 200;
const LEGS = [[-11468, -71511], [-11410, -72057], [-11809, -72958], [-11869, -71553], [-12592, -71155], [-11296, -70331], [-11683, -67847]]
  .map(([x, y]) => ({ x: x! + 16384, y: y! + 73728, z: 173 })); // his route, laid into the test's cell
const travel = (leg: number): Args => ({ package: 'travel', ...LEGS[leg]! });
/** The pause's order in frame `f` of his last steps toward `leg`. */
const stand = (leg: number, f: number, range = 0): Args => ({ package: 'wander', x: LEGS[leg]!.x - 40 + 3 * f, y: LEGS[leg]!.y, z: 173, ...(range ? { range } : {}) });
/** Per place, from the simulator's log: the frames he still moved in, and the seconds from the last order to walk to the pause. */
const RUNS = {
  's2156, one of two strangers (the log has three places; the other one\'s 17 frames for the rest)': [[6, 6], [11, 6.4], [9, 11.5], [17, 9.5], [17, 6], [17, 9], [17, 14]],
  's2218, one player alone, all the way: 28 orders in the fullest minute': [[6, 14.1], [1, 23.9], [8, 10.3], [10, 14.3], [6, 9.2], [9, 28.4], [1, 19.1]],
} as const;

function rig(t: test.TestContext) {
  const step = ScriptOrders.RETURN_SETTLE_MS;
  ScriptOrders.RETURN_SETTLE_MS = 3;
  const sent: Args[] = [];
  const who = (id: number, name: string, system = false) => ({ id, name, charId: `char-${name}`, cellKey: CELL, system,
    peer: { sendEvent: (n: string, b: Args) => { if (n === 'ScriptOrder') sent.push(b['args'] as Args); } } }) as unknown as Player;
  const peer = who(1, 'simpeer', true), ann = who(7, 'Ann');
  let clock = 1_000_000;
  const deps: ScriptOrderDeps = { holderOf: () => 1, player: (id) => [peer, ann].find((p) => p.id === id), phaseRefused: () => false, claimFollow: async () => 'ok', now: () => clock };
  const orders = new ScriptOrders(deps);
  t.after(() => { orders.close(); ScriptOrders.RETURN_SETTLE_MS = step; });
  const give = (args: Args) => orders.handle(ann, { kind: 'ai', cellKey: CELL, ref: { kind: 'ref', index: FARGOTH, contentFile: 0, key: `c:${FARGOTH}:0` }, args: { ...args, order: true }, script: 'lookoutscript' });
  return { orders, give, sent, last: () => sent.at(-1), tick: (ms: number) => { clock += ms; } };
}
const settled = () => new Promise((r) => setTimeout(r, 15)); // the 3 ms above, in real time

for (const [run, stops] of Object.entries(RUNS)) test(`finding 1361: each of the seven walks reaches the simulator, two orders a place: ${run}`, async (t) => {
  const r = rig(t), lost: string[] = [];
  for (const [leg, [frames, way]] of stops.entries()) {
    const got = await r.give(travel(leg));
    await settled();
    if (r.last()?.['package'] !== 'travel' || r.last()?.['x'] !== LEGS[leg]!.x) lost.push(`walk ${leg + 1}: ${got}`);
    r.tick(way * 1000);
    for (let f = 0; f < frames; f++) { await r.give(stand(leg, f)); r.tick(50); }
    await settled();
    if (r.last()?.['package'] !== 'wander') lost.push(`pause ${leg + 1}`);
    r.tick(3000 - frames * 50);
  }
  assert.deepEqual(lost, [], 'his script waits for good at the first one lost');
  assert.equal(r.sent.length, 14, 'a walk and a pause for each place');
});

test('finding 1361: what is a new order still is one: another radius, the walk right behind a pause, a place he was at before', async (t) => {
  const r = rig(t);
  await r.give(travel(0));
  r.tick(4000);
  assert.equal(await r.give(stand(0, 0)), 'forwarded');
  assert.equal(await r.give(stand(0, 1)), 'duplicate');
  assert.equal(await r.give(stand(0, 2, 128)), 'forwarded', 'he may walk about now');
  assert.equal(await r.give(stand(0, 3, 512)), 'forwarded', 'and further');
  r.tick(50);
  assert.equal(await r.give(travel(1)), 'forwarded', 'the frame after the pause');
  r.tick(2000);
  await r.give(stand(1, 0));
  r.tick(50);
  await r.give(travel(0)); // back, within ten seconds of the first time
  await settled();
  assert.deepEqual([r.last()?.['package'], r.last()?.['x']], ['travel', LEGS[0]!.x], 'back to the first place');
  assert.notEqual(argSig({ ...travel(0) }), argSig({ ...travel(0), x: 1 }), 'a walk is its place');
});

for (const watchers of [1, 2]) test(`finding 1361: the pause said in every frame is no arrival, and the next walk is over when he is there and not before (${watchers} watching)`, async (t) => {
  const w = await questWorld(t, { [FARGOTH]: 'fargoth' }, { config: { sharing: { scriptClasses: true }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  w.server.world.acceptScriptOrders = true;
  const orders = (id: number) => evs(w.peer, 'ScriptOrder').filter((o) => o['kind'] === 'ai' && o['by'] === id);
  const watch = async (name: string): Promise<void> => {
    const p = await w.join(name);
    const told = () => evs(p.c, 'ActorAI').filter((e) => e['done'] === true).length;
    const say = (args: Args) => p.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: CELL, ref: R(FARGOTH), script: 'lookoutscript', args: { ...args, order: true } as never });
    for (let leg = 0; leg < 4; leg++) { // each some two seconds: every pause meets the one before within the ten seconds of a repeat
      say(travel(leg));
      await w.peer.waitUntil(() => (orders(p.id).at(-1)?.['args'] as Args | undefined)?.['x'] === LEGS[leg]!.x, `${name}: walk ${leg} reaches the simulator`, 4000);
      await settle(150);
      assert.equal(told(), leg, `${name}: walk ${leg} is not over before he is there`);
      const o: Body = orders(p.id).at(-1)!;
      w.peer.sendEvent('ActorAI', { cellKey: CELL, epoch: w.epoch, ref: o['ref'] as never, done: true, ...(o['vphase'] ? { vphase: o['vphase'] as string } : {}) });
      await p.c.waitUntil(() => told() === leg + 1, `${name}: he is at place ${leg}`, 4000);
      for (let f = 0; f < 34; f++) { say(stand(leg, f)); await settle(25); }
      assert.equal(told(), leg + 1, `${name}: the pause at place ${leg} is not answered "he is there"`);
      assert.equal((orders(p.id).at(-1)!['args'] as Args)['package'], 'wander', `${name}: he was told to stand at place ${leg}`);
    }
    assert.equal(orders(p.id).length, 8, `${name}: a walk and a pause for each place`);
  };
  await Promise.all(Array.from({ length: watchers }, (_, i) => watch(`Watcher${i}`)));
});
