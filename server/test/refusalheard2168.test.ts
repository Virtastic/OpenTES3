// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2163 and 2168: THE SERVER REFUSES, AND THE PAGE NEVER HEARS IT. The line still carries what the page says and
// nothing back. What could not be put down or put away stays theirs; what somebody else had taken first is there once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settle, GROUP_CELL } from './partygroup';
import { GOLD, HOUSE, Mover, RING, everywhere, play, start, sum, type Rules } from './everyplace';

const CUBE = 'misc_dwrv_ark_cube00', RULES: Rules = { warmMoves: true, opFirst: true };
const ENDS = ['lose; back new', 'lose; back login', 'lose; back token', 'kill; back new'];
type Cells = { get(k: string): Promise<{ containers: Record<string, { gold?: number }> }>; markDirty(k: string): void };
/** The chest 301 is a merchant's: one row for everybody, and nothing bound goes in. */
async function shelf(m: Mover): Promise<void> {
  const cells = (m.w.server.world as unknown as { cells: Cells }).cells;
  (await cells.get(GROUP_CELL)).containers['c:301:1']!.gold = 0;
  cells.markDirty(GROUP_CELL);
}
const drain = async (m: Mover): Promise<void> => { await settle(60); await m.w.server.world.drain(); };

for (const how of ['drop', 'put'] as const) for (const again of [false, true]) for (const end of ENDS)
  test(`finding 2168: a quest thing whose ${how} was refused and nobody heard it${again ? ', the pack told again' : ''}, ${end}: it is theirs`, async (t) => {
    const m = await start(t, 'Mover', RULES, { pack: [{ id: GOLD, n: 100 }, { id: CUBE, n: 1 }], chest: [] });
    if (how === 'put') await shelf(m);
    m.line = 'deaf';
    if (how === 'drop') await m.drop(CUBE, 1); else await m.put(301, CUBE, 1);
    if (again) { await drain(m); m.declare(); await drain(m); }
    await play(t, m, `${end}; declare`);
    const at = (await everywhere(m, [CUBE]))[CUBE]!;
    m.c.close();
    assert.deepEqual([at['pack'], sum(at), m.have(CUBE)], [1, 1, 1], JSON.stringify(at));
  });

test('finding 2168: seventy puts waiting for a busy room, all refused, nobody heard it: all seventy are theirs', async (t) => {
  const m = await start(t, 'Mover', RULES, { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 70 }], chest: [] });
  const world = m.w.server.world as unknown as { inCellQueue(k: string, f: () => Promise<void>): Promise<void> };
  let go!: () => void;
  const busy = world.inCellQueue(GROUP_CELL, () => new Promise<void>((r) => { go = r; }));
  const tell = m.declare; m.declare = () => {};
  m.line = 'deaf'; m.rush = true;
  await m.refused(async () => {
    for (let i = 0; i < 70; i++) await m.put(301, RING, 1);
    await settle(200);
    go(); await busy;
  });
  m.rush = false; m.declare = tell;
  await play(t, m, 'lose; back new');
  const at = (await everywhere(m, [RING]))[RING]!;
  m.c.close();
  assert.deepEqual([at['pack'], sum(at), m.have(RING)], [70, 70, 70], JSON.stringify(at));
});

test('finding 2168: of two rings one was refused on the ground and one is used up meanwhile: one is left', async (t) => {
  const m = await start(t, 'Mover', RULES, { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }], chest: [] });
  m.line = 'deaf';
  await m.refused(() => m.drop(RING, 1));
  m.add(RING, -1); m.declare(); await drain(m);
  await play(t, m, 'lose; back new; declare');
  const at = (await everywhere(m, [RING]))[RING]!;
  m.c.close();
  assert.deepEqual([at['pack'], sum(at), m.have(RING)], [1, 1, 1], JSON.stringify(at));
});

for (const slow of [false, true]) for (const end of ENDS)
  test(`finding 2168: the refusal heard${slow ? ', and the return reported like a gain' : ''}, the pack not told any more, ${end}: once`, async (t) => {
    const m = await start(t, 'Mover', RULES, { pack: [{ id: GOLD, n: 100 }, { id: CUBE, n: 1 }], chest: [] });
    m.slowNo = slow;
    const tell = m.declare; let told = 0;
    m.declare = () => { if (told++ === 0) tell.call(m); }; // the drop's own; the one after the return is lost
    await m.drop(CUBE, 1);
    assert.equal(m.have(CUBE), 1, 'it came back');
    await drain(m);
    m.declare = tell;
    await play(t, m, `${end}; declare`);
    const at = (await everywhere(m, [CUBE]))[CUBE]!;
    m.c.close();
    assert.deepEqual([at['pack'], sum(at), m.have(CUBE)], [1, 1, 1], JSON.stringify(at));
  });

test('finding 2168: a refusal that was heard holds nothing back: put down in earnest a moment later, given away, it is gone', async (t) => {
  const m = await start(t, 'Mover', RULES, { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }], chest: [] });
  await m.refused(() => m.drop(RING, 1));
  assert.equal(m.have(RING), 2);
  m.add(RING, -1); m.declare(); await m.answers(); // used up
  assert.equal((await everywhere(m, [RING]))[RING]!['pack'], 1);
  await play(t, m, `drop ${RING} 1; lose; back new; declare`);
  const at = (await everywhere(m, [RING]))[RING]!;
  m.c.close();
  assert.deepEqual([at['pack'], sum(at), m.have(RING)], [0, 1, 0], JSON.stringify(at));
});

// One message is all the server hears before the line dies, and the same page comes back: no pack told says what the page thinks.
for (const how of ['drop', 'put'] as const) for (const end of ['lose; back login', 'lose; back token', 'lose; back new', 'kill; back token'])
  test(`finding 2168: only the ${how} of a quest thing was heard, and refused, ${end}: it is theirs`, async (t) => {
    const m = await start(t, 'Mover', RULES, { pack: [{ id: GOLD, n: 100 }, { id: CUBE, n: 1 }], chest: [] });
    if (how === 'put') await shelf(m);
    m.left = 1;
    if (how === 'drop') await m.drop(CUBE, 1); else await m.put(301, CUBE, 1);
    await drain(m);
    if (end.startsWith('kill')) await m.w.server.flush();
    await play(t, m, `${end}; declare`);
    const at = (await everywhere(m, [CUBE]))[CUBE]!;
    m.c.close();
    assert.deepEqual([at['pack'], sum(at), m.have(CUBE)], [1, 1, 1], JSON.stringify(at));
  });

// Two of a kind, one used up and the pack told; then the other is refused. What had really left does not come back.
for (const how of ['drop', 'put'] as const) for (const told of [false, true]) for (const end of ENDS.slice(0, 3))
  test(`finding 2168: one of two was used up, and the ${how} of the other is refused${told ? ', the pack told behind it' : ''}, ${end}: one is left`, async (t) => {
    const m = await start(t, 'Mover', RULES, { pack: [{ id: GOLD, n: 100 }, { id: CUBE, n: 2 }], chest: [] });
    if (how === 'put') await shelf(m);
    m.add(CUBE, -1); m.declare(); await m.answers();
    if (told) m.line = 'deaf'; else m.left = 1;
    if (how === 'drop') await m.drop(CUBE, 1); else await m.put(301, CUBE, 1);
    await drain(m);
    await play(t, m, `${end}; declare`);
    const at = (await everywhere(m, [CUBE]))[CUBE]!;
    m.c.close();
    assert.deepEqual([at['pack'], sum(at), m.have(CUBE)], [1, 1, 1], JSON.stringify(at));
  });

// The other side of it: what a pack told before its own drop, or between two of them, had taken off is all still theirs.
for (const [what, n] of [['the pack overtook the drop', 1], ['two put down one after the other', 2]] as const) for (const end of ENDS.slice(0, 3))
  test(`finding 2168: ${what}, all refused, ${end}: nothing is gone`, async (t) => {
    const m = await start(t, 'Mover', RULES, { pack: [{ id: GOLD, n: 100 }, { id: CUBE, n }], chest: [] }), tell = m.declare;
    m.line = 'deaf';
    if (n === 1) { m.add(CUBE, -1); m.declare(); m.add(CUBE, 1); m.declare = () => {}; await m.drop(CUBE, 1); m.declare = tell; }
    else { m.rush = true; await m.drop(CUBE, 1); await m.drop(CUBE, 1); m.rush = false; }
    await drain(m);
    await play(t, m, `${end}; declare`);
    const at = (await everywhere(m, [CUBE]))[CUBE]!;
    m.c.close();
    assert.deepEqual([at['pack'], sum(at), m.have(CUBE)], [n, n, n], JSON.stringify(at));
  });

/** Two at one shelf; the second one's line carries nothing back. */
async function two(t: Parameters<typeof start>[0]): Promise<{ a: Mover; b: Mover; all: (id: string) => Promise<number>; pack: (m: Mover, id: string) => Promise<number> }> {
  const pack = [{ id: GOLD, n: 100 }, { id: RING, n: 1 }], chest = [{ id: RING, n: 1 }, { id: GOLD, n: 50 }];
  const a = await start(t, 'Anna', RULES, { pack, chest }), b = new Mover(a.w, 'Berta', RULES);
  await shelf(a);
  await b.first(pack.map((i) => ({ ...i })));
  for (const x of chest) for (const c of [301, 302]) b.box(c, x.id, x.n);
  const held = async (m: Mover, id: string): Promise<number> => (await everywhere(m, [id]))[id]!['pack']!;
  return { a, b, pack: held, all: async (id) => { const at = (await everywhere(a, [id]))[id]!; return at['pack']! + await held(b, id) + at['chest 301']! + at[`floor of ${GROUP_CELL}`]!; } };
}

for (const [id, n] of [[RING, 1], [GOLD, 50]] as const) for (const again of [false, true]) for (const end of ENDS.slice(0, 3))
  test(`finding 2163: ${id} was gone before they reached for it and nobody told them${again ? ', the pack told again' : ''}, ${end}: there once`, async (t) => {
    const { a, b, all, pack } = await two(t), before = await all(id);
    b.line = 'deaf';
    await a.take(301, id, n); await b.take(301, id, n);
    if (again) { await drain(b); b.declare(); await drain(b); }
    await play(t, b, `${end}; declare`);
    const now = [await all(id), await pack(b, id)];
    a.c.close(); b.c.close();
    assert.deepEqual([...now, b.have(id)], [before, id === RING ? 1 : 100, id === RING ? 1 : 100]);
  });

for (const again of [false, true]) for (const end of ENDS.slice(0, 3))
  test(`finding 2163: the same with a ring on the ground, taken by the game first${again ? ', the pack told again' : ''}, ${end}`, async (t) => {
    const { a, b, all, pack } = await two(t);
    await a.drop(RING, 1);
    const [net, it] = [...a.floor][0]!, before = await all(RING);
    b.floor.set(net, it); b.line = 'deaf';
    await a.pick({ net }); await b.grab({ net });
    if (again) { await drain(b); b.declare(); await drain(b); }
    await play(t, b, `${end}; declare`);
    const now = [await all(RING), await pack(b, RING)];
    a.c.close(); b.c.close();
    assert.deepEqual([...now, b.have(RING)], [before, 1, 1]);
  });

for (const end of ['lose; back login', 'lose; back token', 'lose; back new'])
  test(`finding 2163: only the take of what was gone already was heard, ${end}: there once`, async (t) => {
    const { a, b, all, pack } = await two(t), before = await all(RING);
    await a.take(301, RING, 1);
    b.left = 1; await b.take(301, RING, 1);
    await drain(b);
    await play(t, b, `${end}; declare`);
    const now = [await all(RING), await pack(b, RING)];
    a.c.close(); b.c.close();
    assert.deepEqual([...now, b.have(RING)], [before, 1, 1]);
  });
for (const end of ['lose; back login', 'lose; back token', 'lose; back new'])
  test(`finding 2163: the same with a ring on the ground, taken by the game first, only the ask heard, ${end}`, async (t) => {
    const { a, b, all, pack } = await two(t);
    await a.drop(RING, 1);
    const [net, it] = [...a.floor][0]!, before = await all(RING);
    b.floor.set(net, it);
    await a.pick({ net });
    b.left = 1; await b.grab({ net });
    await drain(b);
    await play(t, b, `${end}; declare`);
    const now = [await all(RING), await pack(b, RING)];
    a.c.close(); b.c.close();
    assert.deepEqual([...now, b.have(RING)], [before, 1, 1]);
  });

test('finding 2163: refused, and in the same moment another one of the kind from their own chest: that one is theirs at once', async (t) => {
  const { a, b, all, pack } = await two(t), before = await all(RING);
  b.line = 'deaf';
  await a.take(301, RING, 1); await b.take(301, RING, 1);
  await b.go(HOUSE); // that chest stands in the house: from outside the take is refused too
  await b.take(302, RING, 1);
  await drain(b); b.declare(); await drain(b);
  const told = await pack(b, RING);
  await play(t, b, 'lose; back new; declare');
  const now = [await all(RING), await pack(b, RING)];
  a.c.close(); b.c.close();
  assert.deepEqual([told, ...now, b.have(RING)], [2, before + 1, 2, 2]); // the chest 302 is not in the count
});

test('finding 2163: a refused take that was heard holds nothing back: the next one is in the pack', async (t) => {
  const { a, b, pack } = await two(t);
  await a.take(301, RING, 1); await b.take(301, RING, 1);
  assert.equal(b.have(RING), 1, 'it went back');
  await play(t, b, 'declare');
  b.add(RING, 1); b.declare(); await b.answers(); // one the server did not see come (bought, brewed)
  const now = await pack(b, RING);
  a.c.close(); b.c.close();
  assert.equal(now, 2);
});
