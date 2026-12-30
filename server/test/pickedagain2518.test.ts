// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2518 (OT3-2722, s2364 part 272201): a thing that had come into the pack a moment ago in a way the server does not see, laid down and picked up again:
// the record did not get it back. Laid down once more at once, the drop was refused; with the line cut in between, the thing was in no place.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, RING, SHIELD, everywhere, play, start, sum } from './everyplace';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }], chest: [{ id: RING, n: 2 }] };
async function onTheFloor(t: TestContext, name: string) {
  const m = await start(t, name, { warmMoves: true, opFirst: true }, BEFORE);
  m.add(SHIELD, 1); await play(t, m, 'declare'); // it has come, and no message says from where
  await m.drop(SHIELD, 1);
  assert.equal(m.floor.size, 1);
  return m;
}
const where = async (m: Awaited<ReturnType<typeof start>>) => { const at = (await everywhere(m, [SHIELD]))[SHIELD]!; return { all: sum(at), record: at['pack'], page: m.have(SHIELD) }; };
/** Picked up, and laid down again before the page has looked at its pack. `cut`: the line goes before that drop. */
async function again(t: TestContext, m: Awaited<ReturnType<typeof start>>, cut = false): Promise<void> {
  const one = m.one.bind(m), declare = m.declare.bind(m);
  m.one = (name, body) => { if (name !== 'PlayerItemAcquired') one(name, body); };
  m.declare = () => {};
  await play(t, m, 'pickup');
  assert.equal(m.have(SHIELD), 1, 'the pickup was granted');
  if (cut) m.left = 0;
  await m.drop(SHIELD, 1);
  m.one = one; m.declare = declare;
}

test('2518: picked up and laid down again at once: it lies there', async (t) => {
  const m = await onTheFloor(t, 'Quick');
  await again(t, m);
  assert.deepEqual(m.log, []);
  await play(t, m, 'declare');
  const at = await where(m);
  m.c.close();
  assert.deepEqual(at, { all: 1, record: 0, page: 0 });
});
for (const end of ['lose; back token', 'lose; back login', 'lose; back new']) test(`2518: the line gone before that drop is heard, ${end}: it is there once`, async (t) => {
  const m = await onTheFloor(t, 'Cut');
  await again(t, m, true);
  await play(t, m, `${end}; declare`);
  const at = await where(m);
  m.c.close();
  assert.deepEqual(at, end.endsWith('new') ? { all: 1, record: 1, page: 1 } : { all: 1, record: 0, page: 0 }, m.log.join('; '));
});
// As it was played: nothing told since the thing was laid down; the page reports the pickup, and its line goes before the drop and the pack behind it.
for (const end of ['lose; back token', 'lose; back login', 'lose; back new', 'kill; back new']) for (const drops of [true, false]) test(`2518: picked up and reported, ${drops ? 'laid down again, ' : ''}the pack not told, ${end}: it is there once`, async (t) => {
  const m = await start(t, 'Played', { warmMoves: true, opFirst: true }, BEFORE), declare = m.declare.bind(m);
  m.add(SHIELD, 1); await play(t, m, 'declare');
  m.declare = () => {};
  await m.drop(SHIELD, 1);
  await play(t, m, 'pickup');
  assert.equal(m.have(SHIELD), 1, 'the pickup was granted');
  m.left = 0;
  if (drops) await m.drop(SHIELD, 1);
  m.declare = declare;
  await play(t, m, `${end}; declare`);
  const at = await where(m);
  m.c.close();
  assert.deepEqual(at, drops && !end.endsWith('new') ? { all: 1, record: 0, page: 0 } : { all: 1, record: 1, page: 1 }, m.log.join('; '));
});
test('2518: picked up, and the session over before the page has told its pack: the record has it', async (t) => {
  const m = await onTheFloor(t, 'Gone'), one = m.one.bind(m), declare = m.declare.bind(m);
  m.one = (name, body) => { if (name !== 'PlayerItemAcquired') one(name, body); };
  m.declare = () => {};
  await play(t, m, 'pickup');
  m.one = one; m.declare = declare;
  await play(t, m, 'lose; back new; declare');
  const at = await where(m);
  m.c.close();
  assert.deepEqual(at, { all: 1, record: 1, page: 1 });
});
for (const [what, acts] of [['picked up, put into a chest and taken out', `pickup; put ${SHIELD} 1; take ${SHIELD} 1`], ['picked up with a window open', 'grab']] as const)
  test(`2518: ${what}, reported, the pack not told, the line gone: it is there once`, async (t) => {
    const m = await start(t, 'Other', { warmMoves: true, opFirst: true }, BEFORE), declare = m.declare.bind(m);
    m.add(SHIELD, 1); await play(t, m, 'declare');
    m.declare = () => {};
    await m.drop(SHIELD, 1);
    await play(t, m, `${acts}; lose`);
    m.declare = declare;
    await play(t, m, 'back new; declare');
    const at = await where(m);
    m.c.close();
    assert.deepEqual(at, { all: 1, record: 1, page: 1 });
  });
test('2518: into a chest and out again, reported, the pack not told, the line gone: it is there once', async (t) => {
  const m = await start(t, 'Chest', { warmMoves: true, opFirst: true }, BEFORE), declare = m.declare.bind(m);
  m.add(SHIELD, 1); await play(t, m, 'declare');
  m.declare = () => {};
  await play(t, m, `put ${SHIELD} 1; take ${SHIELD} 1; lose`);
  m.declare = declare;
  await play(t, m, 'back new; declare');
  const at = await where(m);
  m.c.close();
  assert.deepEqual(at, { all: 1, record: 1, page: 1 });
});
test('2518: two had come, one is laid down and picked up again, reported, the pack not told, the line gone: both are there', async (t) => {
  const m = await start(t, 'Pair', { warmMoves: true, opFirst: true }, BEFORE), declare = m.declare.bind(m);
  m.add(SHIELD, 2); await play(t, m, 'declare');
  m.declare = () => {};
  await m.drop(SHIELD, 1);
  await play(t, m, 'pickup; lose');
  m.declare = declare;
  await play(t, m, 'back new; declare');
  const at = await where(m);
  m.c.close();
  assert.deepEqual(at, { all: 2, record: 2, page: 2 });
});
test('2518: picked up and told as ever: there once, and the next thing out of a chest as well', async (t) => {
  const m = await onTheFloor(t, 'Slow');
  await play(t, m, 'pickup; declare');
  assert.deepEqual(await where(m), { all: 1, record: 1, page: 1 });
  await play(t, m, `take ${RING} 1; declare`);
  const at = (await everywhere(m, [RING]))[RING]!;
  m.c.close();
  assert.deepEqual([at['pack'], at['chest 301'], m.have(RING)], [3, 1, 3]);
});
