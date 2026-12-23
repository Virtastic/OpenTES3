// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1443: what was done on the dead line comes back BEHIND SessionReady and before the page has said which
// cell it stands in. Judged by the cell the server last heard of (or by none, after a new login), it was "out of reach":
// what was put into a chest was gone from the pack and in no chest.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { held, page, rec, type Json } from './deadline';
import { MANIFEST, TestClient } from './helpers';
import type { CellDoc } from '../src/persist/cellstore';
import { contentRef, eventsOf, groupWorld, GROUP_CELL as CELL, settle, until, type Friend, type GroupWorld } from './partygroup';

const HOUSE = 'balmora, council club';
const CHEST = 60;
async function start(t: TestContext): Promise<{ w: GroupWorld; f: Friend; token: string }> {
  const w = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600 } });
  const f = await w.join('Cael');
  f.c.sendEvent('ChargenComplete', {});
  await until(() => f.me.inChargen !== true, 'made');
  f.c.close();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Cael'), 'the first page is gone');
  const hi: Json = await page(w, f);
  t.after(() => f.c.close());
  f.c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 500 }, { id: 'ebony_shield', n: 1 }] });
  await until(() => held(w, f, 'ebony_shield') === 1, 'the pack');
  return { w, f, token: hi['sessionToken'] as string };
}
/** The line dies; the page is back (`token`: resumed, none: signed in anew) and says `said` right behind Ready, then where it is. */
async function back(w: GroupWorld, f: Friend, token: string | undefined, said: [string, Json][], cellKey: string): Promise<void> {
  f.c.ws.terminate();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Cael'), 'the line is dead');
  const c = await TestClient.connect(w.server.port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  if (token) c.sendJson({ t: 'SessionResume', token }); else c.login(f.name, 'hunter22');
  const hi = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  f.c = c; f.id = hi['playerId'] as number;
  said.forEach(([name, body], i) => c.sendEvent(name, { ...body, oseq: i + 1 }));
  await settle(150);
  c.sendCellChange(cellKey, 4000, 4000, 0);
  await until(() => w.server.roster.get(f.id)?.cellKey === cellKey, `in ${cellKey}`);
}
const put = (cellKey: string): [string, Json][] => [
  ['ContainerOpen', { ref: contentRef(CHEST), cellKey, contents: [] }],
  ['ContainerOpRequest', { ref: contentRef(CHEST), cellKey, opId: 1, op: 'put', itemId: 'ebony_shield', n: 1 }],
];
const cellDoc = (w: GroupWorld, cellKey: string): Promise<CellDoc> =>
  (w.server.world as unknown as { cells: { get(k: string): Promise<CellDoc> } }).cells.get(cellKey);
/** In the chest as `f` sees it (OT3-82: each character's own copy). */
const inChest = async (w: GroupWorld, f: Friend, cellKey: string): Promise<number> =>
  ((await cellDoc(w, cellKey)).containers[`c:${CHEST}:1`]?.views?.[f.charId]?.items ?? []).reduce((n, i) => n + (i.id === 'ebony_shield' ? i.n : 0), 0);

for (const [how, resumed] of [['on its token', true], ['signed in anew', false]] as const) {
  for (const cellKey of [CELL, HOUSE]) {
    test(`1443: put into a chest on the dead line, ${cellKey === CELL ? 'where the line died' : 'behind a door'}, back ${how}`, async (t) => {
      const { w, f, token } = await start(t);
      (await cellDoc(w, cellKey)).containers[`c:${CHEST}:1`] = { items: [{ id: 'iron dagger', n: 1 }], stateSeq: 1, origin: [{ id: 'iron dagger', n: 1 }] }; // opened before
      await back(w, f, resumed ? token : undefined, put(cellKey), cellKey);
      await settle(400);
      assert.equal(await inChest(w, f, cellKey), 1);
      assert.equal(eventsOf(f.c, 'ContainerOpResult').some((e) => e['ok'] === true), true);
      assert.equal(rec(w, f).oseq, 2);
    });
  }
}

test('1443: the line dies again before the page said where it stands: nothing is taken as said, and it is said once more', async (t) => {
  const { w, f, token } = await start(t);
  (await cellDoc(w, HOUSE)).containers[`c:${CHEST}:1`] = { items: [{ id: 'iron dagger', n: 1 }], stateSeq: 1, origin: [{ id: 'iron dagger', n: 1 }] };
  f.c.ws.terminate();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Cael'), 'the line is dead');
  const c = await TestClient.connect(w.server.port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  c.sendJson({ t: 'SessionResume', token });
  const hi = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  put(HOUSE).forEach(([name, body], i) => c.sendEvent(name, { ...body, oseq: i + 1 }));
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 500 }] }); // what the pack is by now: behind them, in order
  await settle(300);
  f.c = c;
  assert.equal(rec(w, f).oseq ?? 0, 0);
  assert.equal(held(w, f, 'ebony_shield'), 1, 'the pack is not told ahead of what emptied it');
  await back(w, f, hi['sessionToken'] as string, put(HOUSE), HOUSE);
  await settle(400);
  assert.equal(await inChest(w, f, HOUSE), 1);
});
