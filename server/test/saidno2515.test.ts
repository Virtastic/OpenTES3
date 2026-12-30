// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2515 (OT3-3523): a move was refused and the answer died with the line. The Welcome names it to the page that comes
// back, by a name no other move has, and names nothing else. The price itself is the page's to pay back (the Lua runner, "finding 2515").
import test from 'node:test';
import assert from 'node:assert/strict';
import { SaidNo, SAID_NO_MS, saidKey, stampMove } from '../src/core/saidno';
import { GOLD, RING, start, type Mover, type Rules } from './everyplace';
import { settle } from './partygroup';

const RULES: Rules = { warmMoves: true, opFirst: true };
const move = (seq: number | undefined, opId: unknown, itemId: unknown): Map<string, unknown> => {
  const b = new Map<string, unknown>([['opId', opId], ['itemId', itemId]]);
  if (seq !== undefined) stampMove(b, seq);
  return b;
};
const named = (m: Mover): unknown => m.told['saidNo'];

test('finding 2515: a move is named by its outbox number, its own number and the thing; one without them has no name', () => {
  assert.equal(saidKey(move(12, 7, 'Iron Dagger')), '12.7.iron dagger');
  for (const b of [move(undefined, 7, 'x'), move(12, undefined, 'x'), move(12, 7, undefined), move(12, 1.5, 'x')]) assert.equal(saidKey(b), undefined);
});

test('finding 2515: each character has their own list, for ten minutes, and it does not grow without end', () => {
  const s = new SaidNo();
  s.note('a', move(1, 1, 'cup'), 0);
  s.note('a', move(1, 1, 'cup'), 0);
  s.note('b', move(2, 2, 'fork'), 1000);
  s.note('', move(3, 3, 'bowl'), 0);
  assert.deepEqual([s.of('a', 1000), s.of('b', 1000), s.of('', 1000)], [['1.1.cup'], ['2.2.fork'], []]);
  assert.deepEqual([s.of('a', SAID_NO_MS + 1), s.of('b', SAID_NO_MS + 1)], [[], ['2.2.fork']]);
  for (let i = 0; i < 500; i++) s.note('b', move(i, i, 'x'), 2000);
  const left = s.of('b', 2000);
  assert.deepEqual([left.length, left.at(-1)], [128, '499.499.x']);
});

for (const how of ['take', 'put'] as const)
  test(`finding 2515: a ${how} refused on a line that carries nothing back is named to the page that returns, and the one before it is not`, async (t) => {
    const m = await start(t, 'Mover', RULES, { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 3 }], chest: [{ id: RING, n: 3 }] });
    assert.deepEqual(named(m), [], 'nothing yet');
    assert.deepEqual(m.told['barClaims'], { heard: 0, life: 0 }, 'beside what finding 2601 says in the same record');
    m.line = 'deaf';
    await (how === 'take' ? m.take(301, RING, 1) : m.put(301, RING, 1)); // taken
    await m.refused(() => (how === 'take' ? m.take(301, RING, 1) : m.put(301, RING, 1)));
    await settle(60); await m.w.server.world.drain();
    const e = m.queue.filter((q) => q.name === 'ContainerOpRequest').at(-1)!, body = e.body as { opId: number };
    await m.lose();
    await m.back(false, false);
    const got = named(m);
    m.c.close();
    assert.deepEqual(got, [`${e.seq}.${body.opId}.${RING}`]);
    // The page believes the name only for a thing the same record sets.
    assert.ok((m.told['invSrv'] as string[]).includes(RING), 'and the ring is set by that record');
  });
