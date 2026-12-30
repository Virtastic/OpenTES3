// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2789 (OT3-3802): WHO RAN ON WHILE THE LINE STOOD STILL IS NOT PUT BACK, however long the page kept the line.
// What was sent meanwhile arrives at once and is one long move in the time this server measured. Whoever's line did not stand
// still is judged as before. The stall is made with the server's clock (Date.now ahead), so nothing here waits for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const real = Date.now;
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
type T = { after: (fn: () => unknown) => void };

async function runner(t: T, name: string, speed: number) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { clientAuthority: true } } });
  t.after(() => { Date.now = real; return server.close(); });
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew(name);
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
  let x = 0, ahead = 0;
  const step = speed / 15;
  const settle = async (): Promise<void> => { await pause(150); c.sendJson({ t: 'SessionPing', clientTime: 1 }); await c.waitJson('SessionPong'); };
  return {
    c, settle, step,
    x: () => x,
    /** What the server has them at. */
    at: () => Math.round(server.roster.get(playerId)!.pose!.x),
    back: () => c.inbox.stateBatches.length,
    walk: async (poses: number) => { for (let i = 0; i < poses; i++) { c.sendMove({ x: x += step }); await pause(66); } },
    /** All at once, nothing before it but what `clock` says. */
    atOnce: (poses: number, by = step, border = -1) => {
      for (let i = 0; i < poses; i++) { x += by; if (i === border) c.sendCellChange('1,0', x, 0, 0); else c.sendMove({ x }); }
    },
    clock: (ms: number) => { ahead += ms; const by = ahead; Date.now = () => real() + by; },
  };
}

for (const [who, speed, s] of [['a trained runner', 550, 6], ['a new character', 300, 11], ['the fastest boots', 1100, 5]] as const) {
  test(`${who}, ${s} s without a line: the way made is kept, the last step too`, async (t) => {
    const r = await runner(t, 'Runner', speed);
    await r.walk(6);
    r.clock(s * 1000);
    r.atOnce(s * 15);
    await r.settle(); // ...and they stand still from here on: no other pose comes
    assert.equal(r.back(), 0, 'put back');
    assert.equal(r.at(), Math.round(r.x()), 'where they stand now, not where the budget of poses ran out');
  });
}

test('a border crossed in the stall', async (t) => {
  const r = await runner(t, 'Crosser', 1100);
  await r.walk(6);
  r.clock(3_500);
  r.atOnce(38, r.step, 3); // within the budget of poses, so that each is judged
  await r.settle();
  assert.equal(r.back(), 0, 'put back');
  assert.equal(r.at(), Math.round(r.x()));
});

test('a line that halts once more while the late poses come in', async (t) => {
  const r = await runner(t, 'Halting', 1100);
  await r.walk(6);
  r.clock(6_500);
  r.atOnce(1);
  await pause(30);
  r.clock(500);
  r.atOnce(38, 200); // the way of the whole stall, 7,600 units: too far for the second halt alone
  await r.settle();
  assert.equal(r.back(), 0, 'put back');
  assert.equal(r.at(), Math.round(r.x()));
});

test('a pose kept back does not follow them through a door', async (t) => {
  const r = await runner(t, 'Doorway', 550);
  await r.walk(6);
  r.atOnce(60, 1);
  r.c.sendCellChange('Some House', 5_000, 5_000, 0);
  await r.settle();
  await pause(150);
  assert.equal(r.back(), 0, 'put back in the doorway');
  assert.equal(r.at(), 5_000, 'a place of the old room in the new one');
});

test('the same way without a stall is refused as before', async (t) => {
  const r = await runner(t, 'Straight', 550);
  await r.walk(6);
  const stood = r.at();
  r.atOnce(33, 100);
  await r.settle();
  assert.ok(r.back() > 0, 'taken without a word');
  assert.ok(r.at() - stood < 3_300, `they were let go all the way: ${r.at() - stood}`);
});

test('...with a border in it too, and once the stall is over', async (t) => {
  const a = await runner(t, 'Border', 550);
  await a.walk(6);
  a.atOnce(36, 100, 2);
  await a.settle();
  assert.ok(a.back() > 0, 'a border alone gives no time');
  Date.now = real;
  const b = await runner(t, 'After', 550);
  await b.walk(6);
  b.clock(6_000);
  b.atOnce(30);
  await b.walk(30); // two seconds of an ordinary line
  assert.equal(b.back(), 0);
  b.atOnce(33, 100);
  await b.settle();
  assert.ok(b.back() > 0, 'a stall long over still counted');
});

test('standing still is no stall: the page goes on saying what its keys do', async (t) => {
  const r = await runner(t, 'Stander', 550);
  await r.walk(6);
  for (let i = 0; i < 15; i++) { r.c.sendInput({}); await pause(66); }
  r.atOnce(34, 100);
  await r.settle();
  assert.ok(r.back() > 0, 'a rest counted as a stall');
});

test('a stall gives its own time and no more', async (t) => {
  const r = await runner(t, 'Far', 550);
  await r.walk(6);
  r.clock(1_000);
  r.atOnce(3, 20_000);
  await r.settle();
  assert.ok(r.back() > 0, 'taken without a word');
});
