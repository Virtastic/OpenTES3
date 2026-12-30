// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2513: WHAT IS TAKEN FROM A CHEST OR PUT INTO IT SURVIVES A DROPPED LINE ONCE, also at the chest's first opening
// (everyplace.ts counts).
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, settle, GROUP_CELL } from './partygroup';
import { GOLD, RING, everywhere, play, start, sum, type Mover } from './everyplace';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
const AT = { ref: contentRef(301), cellKey: GROUP_CELL };

/** Somebody has just opened the chest 301, and the simulator has not said yet what is in it. Returns its answer. */
async function opened(t: TestContext, name: string): Promise<{ m: Mover; answer: () => Promise<void> }> {
  const m = await start(t, name, { warmMoves: true, opFirst: true }, BEFORE);
  const { cells } = m.w.server.world as unknown as { cells: { get(k: string): Promise<{ containers: Record<string, unknown> }> } };
  delete (await cells.get(GROUP_CELL)).containers['c:301:1'];
  m.c.sendEvent('ContainerOpen', { ...AT, contents: [] } as never);
  const ask = (await m.w.peer.waitEvent('ContainerSeedAsk')).value as { vphase?: string };
  return { m, answer: async () => {
    m.w.peer.sendEvent('ContainerOpen', { ...AT, contents: BEFORE.chest, ...(ask.vphase ? { vphase: ask.vphase } : {}) } as never);
    for (let i = 0; i < 100 && (await cells.get(GROUP_CELL)).containers['c:301:1'] === undefined; i++) await settle(20);
    await m.w.server.world.drain();
  } };
}
type Inside = { enqueue(f: () => Promise<void>, lane: string): void; cells: { get(k: string): Promise<{ containers: Record<string, { items: { id: string; n: number }[]; views?: Record<string, { items: { id: string; n: number }[] }> }> }> } };
const inside = (m: Mover): Inside => m.w.server.world as unknown as Inside;
async function counted(m: Mover, id: string, n: number): Promise<void> {
  const at = (await everywhere(m, [id]))[id]!;
  m.c.close();
  assert.equal(sum(at), n, `${JSON.stringify(at)}, the page has ${m.have(id)}; ${m.log.join('; ')}`);
  assert.equal(m.have(id), at['pack'], 'the page and the record');
}

for (const [what, id, n, acts] of [
  ['a ring, 1', RING, 6, 'take ring_test_a 1'],
  ['gold, 1', GOLD, 200, 'take gold_001 20'],
  ['a ring, 2', RING, 6, 'put ring_test_a 1'],
  ['gold, 2', GOLD, 200, 'put gold_001 30'],
  ['a ring, 3', RING, 6, 'take ring_test_a 1; put ring_test_a 1'],
] as const) {
  for (const back of ['token', 'new']) test(`2513: counted once over a dropped line: ${what}, ${back === 'new' ? 'a new page' : 'the page comes back'}`, async (t) => {
    const { m, answer } = await opened(t, 'Parker');
    await play(t, m, `${acts}; declare; lose`);
    await answer();
    await play(t, m, `back ${back}; declare`);
    await counted(m, id, n);
  });
  test(`2513: counted once: ${what}, the line holds`, async (t) => {
    const { m, answer } = await opened(t, 'Parker');
    await play(t, m, `${acts}; declare`);
    await answer();
    await play(t, m, 'settle; declare; settle; declare');
    await counted(m, id, n);
    assert.deepEqual(m.log, [], 'nothing was refused');
  });
}

for (const what of ['take', 'put'] as const) test(`2513: counted once over a dropped line: the cell was busy, ${what}`, async (t) => {
  const { m, answer } = await opened(t, 'Parker');
  let free = (): void => {};
  inside(m).enqueue(() => new Promise<void>((res) => { free = res; }), GROUP_CELL);
  t.after(() => free());
  await play(t, m, `rush; ${what} ring_test_a 1; settle`);
  m.c.ws.terminate(); // (Mover.lose waits for the cell)
  await m.gone();
  free();
  await m.w.server.world.drain();
  await answer();
  await play(t, m, 'rush off; back token; declare');
  await counted(m, RING, 6);
});

test('2513: two at the chest, and the line of one of them is gone: the other one has theirs, once', async (t) => {
  const { m, answer } = await opened(t, 'Parker');
  const f = await m.w.join('Friend');
  f.c.sendEvent('ContainerOpen', { ...AT, contents: [] } as never);
  f.c.sendEvent('ContainerOpRequest', { ...AT, opId: 7, op: 'take', itemId: RING, n: 1 } as never);
  await play(t, m, 'take ring_test_a 1; declare; lose');
  await answer();
  assert.equal(((await f.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 7)).value as { ok: boolean }).ok, true);
  await play(t, m, 'back token; declare; settle');
  assert.equal(f.c.inbox.events.filter((e) => e.name === 'ContainerOpResult').length, 0, 'answered once');
  const row = (await inside(m).cells.get(GROUP_CELL)).containers['c:301:1']!;
  assert.equal(row.views?.[f.charId]?.items.find((i) => i.id === RING)?.n, 1, "the friend's own look into the chest");
  await counted(m, RING, 6);
});
