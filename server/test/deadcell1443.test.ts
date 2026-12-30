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
async function start(t: TestContext, rules: Json = {}): Promise<{ w: GroupWorld; f: Friend; token: string }> {
  const w = await groupWorld(t, { rules, limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600 } });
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
async function back(w: GroupWorld, f: Friend, token: string | undefined, said: [string, Json][], cellKey: string, unstamped: [string, Json][] = []): Promise<void> {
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
  for (const [name, body] of unstamped) c.sendEvent(name, body as { n: number });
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

test('1443: a page that needs a while to stand in its place: a chat line goes through meanwhile, the chest is judged by the place, the pack behind it', async (t) => {
  const { w, f } = await start(t);
  const other = await w.join('Listener');
  (await cellDoc(w, HOUSE)).containers[`c:${CHEST}:1`] = { items: [{ id: 'iron dagger', n: 1 }], stateSeq: 1, origin: [{ id: 'iron dagger', n: 1 }] };
  f.c.ws.terminate();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Cael'), 'the line is dead');
  const c = await TestClient.connect(w.server.port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  c.login(f.name, 'hunter22');
  await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  f.c = c;
  put(HOUSE).forEach(([name, body], i) => c.sendEvent(name, { ...body, oseq: i + 1 }));
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 500 }] });
  c.sendEvent('ChatSend', { channel: 'say', text: 'still loading' });
  await until(() => other.c.inbox.events.some((e) => e.name === 'ChatMessage' && JSON.stringify(e.value).includes('still loading')), 'the chat line is heard');
  await settle(9_000); // longer than the eight seconds it was at first
  assert.equal(rec(w, f).oseq ?? 0, 0, 'still waiting');
  c.sendCellChange(HOUSE, 4000, 4000, 0);
  await until(() => rec(w, f).oseq === 2, 'said');
  await settle(300);
  assert.equal(await inChest(w, f, HOUSE), 1);
  assert.equal(held(w, f, 'ebony_shield'), 0, 'and the pack without it, behind that');
});

test('1443: put into the chest, then dead: the page repeats the death before it says its cell; the chest has it, and A is down there, not sent to a shrine', async (t) => {
  const { w, f, token } = await start(t, { downed: true, downedWhenAlone: true });
  (await cellDoc(w, HOUSE)).containers[`c:${CHEST}:1`] = { items: [{ id: 'iron dagger', n: 1 }], stateSeq: 1, origin: [{ id: 'iron dagger', n: 1 }] };
  await back(w, f, token, [...put(HOUSE), ['PlayerDeath', { n: 1 }]], HOUSE, [['PlayerDeath', { n: 1 }]]);
  await settle(400);
  assert.equal(await inChest(w, f, HOUSE), 1);
  assert.deepEqual([eventsOf(f.c, 'PlayerDowned').length, eventsOf(f.c, 'PlayerRespawn').length], [1, 0]);
});

// The Exit in the moment before the page has said its cell. Released there, the put would be refused (no cell to judge it by) and
// yet count as said, and so would the stage behind it: the browser throws away what the server's number has passed.
test('1443: Exit before the page said where it stands: all of it is undone together, and what the browser keeps is heard at the next login', async (t) => {
  const { w, f, token } = await start(t);
  (await cellDoc(w, HOUSE)).containers[`c:${CHEST}:1`] = { items: [{ id: 'iron dagger', n: 1 }], stateSeq: 1, origin: [{ id: 'iron dagger', n: 1 }] };
  f.c.ws.terminate();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Cael'), 'the line is dead');
  const c = await TestClient.connect(w.server.port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  c.sendJson({ t: 'SessionResume', token });
  await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  f.c = c;
  const stage = { questId: 'heard', index: 10, oseq: 3 };
  put(HOUSE).forEach(([name, body], i) => c.sendEvent(name, { ...body, oseq: i + 1 }));
  c.sendEvent('JournalEntry', stage);
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 500 }] }); // the pack without the shield
  c.sendEvent('PlayerLeaving', {});
  await c.closed;
  const hi = await page(w, f); // the next login, from the character screen
  assert.equal((hi['flags'] as Json)['oseq'], 0, 'nothing counts as said, so the browser still has the stage');
  assert.equal(held(w, f, 'ebony_shield'), 1, 'the shield is in the pack');
  assert.equal(await inChest(w, f, HOUSE), 0, 'and in no chest');
  assert.equal(rec(w, f).journal?.['heard'], undefined);
  f.c.sendEvent('JournalEntry', stage); // the browser's stored tail: a stage is kept there, a chest is not
  await until(() => rec(w, f).journal?.['heard'] === 10 && rec(w, f).oseq === 3, 'the stage is heard');
  assert.equal(held(w, f, 'ebony_shield'), 1);
});
