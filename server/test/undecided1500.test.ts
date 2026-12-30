// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1500, from the review: what the server owes a take that is NOT DECIDED YET: at the end of the session, for a put
// behind it, and when the holder of a pickpocket's victim says no.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUP_CELL, contentRef } from './partygroup';
import { GOLD, RING, SHIELD, everywhere, play, start, sum, type Mover } from './everyplace';
const RULES = { warmMoves: true, opFirst: true };
const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
type Lanes = { enqueue(f: () => unknown, lane: string): void; pickpocket: { mode: string; roll: () => Promise<string> } };
const lanes = (m: Mover): Lanes => m.w.server.world as unknown as Lanes;
/** The cell is busy for so long: a take in it waits. */
const hold = (m: Mover, ms: number): void => lanes(m).enqueue(() => sleep(ms), GROUP_CELL);
test('1500: five coins told, then a take that still waits for its cell when the session ends: the five are kept', async (t) => {
  const m = await start(t, 'Zed', RULES, BEFORE);
  m.one('PlayerItemAcquired', { id: GOLD, n: 5 });
  await sleep(50);
  hold(m, 400);
  m.one('ContainerOpRequest', { ref: contentRef(301), cellKey: GROUP_CELL, opId: 1, op: 'take', itemId: GOLD, n: 3 });
  await sleep(50);
  await m.lose(); await sleep(600); await m.w.server.world.drain();
  await m.back(true); await play(t, m, 'declare');
  const at = (await everywhere(m, [GOLD]))[GOLD]!; m.c.close();
  assert.equal(sum(at), 205, JSON.stringify(at));
});
test('1500: a put waits only for the takes heard before it: one behind it does not hold everybody up', async (t) => {
  const m = await start(t, 'Zoe', RULES, BEFORE);
  hold(m, 30);
  const take = (opId: number) => m.one('ContainerOpRequest', { ref: contentRef(301), cellKey: GROUP_CELL, opId, op: 'take', itemId: GOLD, n: 1 });
  take(1); m.one('PlayerItemAcquired', { id: GOLD, n: 1 });
  m.one('ContainerOpRequest', { ref: contentRef(301), opId: 2, op: 'put', itemId: GOLD, n: 1 });
  take(3);
  await sleep(20);
  const at = Date.now();
  await new Promise<void>((r) => lanes(m).enqueue(() => r(), 'some other cell'));
  const waited = Date.now() - at;
  m.c.close();
  assert.ok(waited < 300, `another cell waited ${waited} ms`);
});
test('1500: a pickpocket is caught after the thing went into a chest: it is there once, and the next take pays for nothing', async (t) => {
  const m = await start(t, 'Zak', RULES, BEFORE), w = lanes(m);
  w.pickpocket.mode = 'enforce';
  w.pickpocket.roll = () => sleep(150).then(() => 'detected');
  m.one('ContainerOpRequest', { ref: contentRef(301), cellKey: GROUP_CELL, opId: 1, op: 'take', itemId: RING, n: 1, pick: true });
  m.one('PlayerItemAcquired', { id: RING, n: 1 });
  m.one('ContainerOpRequest', { ref: contentRef(301), cellKey: GROUP_CELL, opId: 2, op: 'put', itemId: RING, n: 1 });
  await sleep(400);
  const p = m.w.server.roster.inWorld().find((x) => x.name === 'Zak')!;
  const at = (await everywhere(m, [RING]))[RING]!; m.c.close();
  assert.equal(sum(at), 6, JSON.stringify(at));
  assert.equal(p.paidAhead?.size ?? 0, 0, 'nothing is left to be charged to the next take');
});
// A take of one that waits for its cell while the page goes on. T the take, R its report, U one is used up (only the pack tells), D the pack
// as the page has it, P and X all of them put into the chest or dropped (a drop is always followed by a D).
// x and p: one of them, the others stay in the pack. S and V: a take of two and its report. q and b: a put and a drop of one, each refused
// for a reason of its own (a lock, too many drops a minute): that one stays theirs whatever becomes of the take.
const ORDERS = ['TRXD', 'TRTRXD', 'XTRXD', 'XTRDXD', 'TRUD', 'TRUDXD', 'TRXDTRD', 'TRPDTRXD', 'TRDXTRD', 'TRDPD'];
const SOME = ['xTRD', 'pTRD', 'TRxD', 'TRpD', 'TRxDxD', 'TRpDpD', 'xTRxD', 'pTRpD', 'TRDxD', 'TRDpD', 'TRDxTRD', 'TRxDTRD', 'TRxTRxD', 'TRxxD', 'TRppD', 'TRxpD', 'TRpxD', 'TRxDTRXD'];
const REFUSED = ['SVPD', 'SVXD', 'SVqD', 'SVbqD', 'TRqD', 'TRbD', 'TRqqD', 'TRbpD', 'TRxqD', 'TRbqD', 'qTRD', 'bTRD', 'TRqDTRD', 'TRDbD', 'SVpqD', 'SVqpD', 'SVxqqD', 'SVbbqD', 'TRxDqD', 'TRbDqD', 'TRxDpD', 'TRUDqD'];
for (const [title, owns, orders] of [['', [0, 1], ORDERS], [', and they have some of it already', [1, 3], SOME], [', and what went after it is refused as well', [1, 2, 3], REFUSED]] as const) for (const there of [3, 0]) test(`1500: a take that waits, ${there ? 'and lands' : 'and is refused'}: what the page did meanwhile is counted once${title}`, async (t) => {
  const bad: string[] = [];
  for (const own of owns) for (const order of orders) await t.test(`${order}, ${own} in the pack`, async (t) => {
    const m = await start(t, 'Hal', RULES, { pack: [{ id: GOLD, n: 9 }, ...(own ? [{ id: SHIELD, n: own }] : [])], chest: there ? [{ id: SHIELD, n: there }] : [] });
    hold(m, 250);
    let have = own, used = 0, op = 100, back = 0;
    const w = m.w.server.world as unknown as { placesBy: Map<number, number[]>; containerOp(p: { peer: { sendEvent(n: string, v: unknown): void } }, b: Map<string, unknown>, again: boolean, pre?: { refused?: boolean }): Promise<boolean | undefined> };
    const me = m.w.server.roster.inWorld().find((p) => p.name === 'Hal')!, no = new Set<number>(), real = w.containerOp.bind(w);
    w.containerOp = async (p, b, again, pre) => {
      if (!no.has(b.get('opId') as number)) return real(p, b, again, pre);
      p.peer.sendEvent('ContainerOpResult', { opId: b.get('opId'), ok: false, reason: 'locked', stateSeq: 0 });
      if (pre) pre.refused = true;
      return false;
    };
    const chest = { ref: contentRef(301), cellKey: GROUP_CELL, itemId: SHIELD };
    for (const c of order) {
      if (c === 'T' || c === 'S') { const n = c === 'S' ? 2 : 1; m.one('ContainerOpRequest', { ...chest, opId: op++, op: 'take', n }); have += n; }
      if (c === 'R' || c === 'V') m.one('PlayerItemAcquired', { id: SHIELD, n: c === 'V' ? 2 : 1 });
      if (c === 'U') { have--; used++; }
      if (c === 'D') { if (have) m.pack.set(SHIELD, have); else m.pack.delete(SHIELD); m.declare(); }
      if ('Ppq'.includes(c)) { const n = c === 'P' ? have : 1; if (c === 'q') { no.add(op); back++; } m.one('ContainerOpRequest', { ...chest, opId: op++, op: 'put', n }); have -= n; }
      if ('Xxb'.includes(c)) { const n = c === 'X' ? have : 1; if (c === 'b') { w.placesBy.set(me.id, new Array(10_000).fill(Date.now())); back++; } m.one('ObjectSpawnRequest', { tempId: op++, recordId: SHIELD, cellKey: GROUP_CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: n, fromInventory: true }); have -= n; }
      await sleep(5);
    }
    await sleep(350); await m.w.server.world.drain(); await sleep(20);
    const at = (await everywhere(m, [SHIELD]))[SHIELD]!, all = sum(at); m.c.close();
    // Refused: never more than there was, and what was theirs before is all there. What was used up of it is the page's own to give back.
    if (there ? all !== 2 * there + own - used || at['pack'] !== have + back : all > own || all < own - used) bad.push(`${order}, own ${own}: ${all}, page ${have} ${JSON.stringify(at)}`);
  });
  assert.deepEqual(bad, []);
});
