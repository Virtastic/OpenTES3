// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1384, with 737, 1381, 1382 and 1416: WHAT A QUEST LINE GIVES IS COUNTED ONCE, wherever the line went dead.
// The player has put a ring and gold in a chest a moment ago, so the server's count of both stands over the page's. A quest line
// gives a ring and gold: the stage, the report of the ring and the report of the gold go out in this order, and the server
// hears none, one, two or all of them. The page comes back (or a new one, or to a server that was killed and started again), says the
// rest again, goes once more, and is closed before it declares its pack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync } from 'node:fs';
import { startServer } from '../src/server';
import { tmpDataDir } from './helpers';
import { page, threeOnTheRoad, rec, held, stage, GOLD, type Json } from './deadline';
import { until } from './partygroup';

const RING = 'ring_test_a', CHEST = { __refnum: { index: 301, contentFile: 0 } };
const tables = {
  'phase-quests.json': { hort: { name: 'H', stages: [10, 50], items: { 50: { [RING]: 1 } } } },
  'phase-ref-effects.json': { stages: {}, writers: { 'hort:50': ['info:1'] } },
};
type Item = { id: string; n: number; line?: boolean };
const count = (l: Item[] | undefined, id: string) => (l ?? []).reduce((n, i) => n + (i.id.toLowerCase() === id ? i.n : 0), 0);
const said: [string, Json][] = [
  ['JournalEntry', { questId: 'hort', index: 50 }],
  ['PlayerItemAcquired', { id: RING, n: 1, script: true }],
  ['PlayerItemAcquired', { id: GOLD, n: 200, script: true }],
];

for (const killed of [false, true]) for (const heard of [0, 1, 2, 3]) test(`1384: the server heard ${heard} of the three before ${killed ? 'it was killed' : 'the line went dead'}`, async (t) => {
  const { w, c, token } = await threeOnTheRoad(t, tables);
  c.c.sendEvent('ChargenComplete', {}); // a new login is given a record only then
  c.c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'nightblade', name: 'Cael' });
  await until(() => rec(w, c).appearance !== undefined, 'a finished character');
  await stage(w, c, 'hort', 10);
  c.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 500 }, { id: RING, n: 3 }] });
  await until(() => held(w, c, RING) === 3, 'three rings');
  const cellKey = c.me.cellKey!;
  c.c.sendEvent('ContainerOpen', { ref: CHEST, cellKey, contents: [] });
  const ask = (await w.peer.waitEvent('ContainerSeedAsk')).value as { vphase?: string }; // the simulator says what is in it
  w.peer.sendEvent('ContainerOpen', { ref: CHEST, cellKey, contents: [], ...(ask.vphase ? { vphase: ask.vphase } : {}) });
  await c.c.waitEvent('ContainerState');
  for (const [opId, itemId, n] of [[1, RING, 1], [2, GOLD, 100]] as const) {
    c.c.sendEvent('ContainerOpRequest', { ref: CHEST, cellKey, opId, op: 'put', itemId, n } as never);
    assert.equal(((await c.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok, true);
  }
  assert.deepEqual([held(w, c, RING), held(w, c, GOLD), [...rec(w, c).invSrv!].sort()], [2, 400, [GOLD, RING]]);
  said.slice(0, heard).forEach(([ev, body], i) => c.c.sendEvent(ev, { ...body, oseq: i + 1 } as never));
  await until(() => (c.me.oseqApplied ?? 0) === heard, 'heard');

  type Rec = { inventory: Item[]; gives?: Item[] };
  // The page's own count (reconcile.lua withStoredPack): the record, with what the server has not heard, less what it counts already.
  const shows = (r: Rec, rest: [string, Json][]) => [RING, GOLD].map((id) => count(r.inventory, id)
    + Math.max(0, count(rest.filter(([ev]) => ev === 'PlayerItemAcquired').map(([, b]) => b as Item), id) - count(r.gives?.filter((g) => g.line), id)));
  let on = w, tok: string | undefined = token;
  if (killed) {
    await w.server.flush(); // the row as it is on disk now; the session never ends
    const dir = tmpDataDir(), saved = process.env.OMW_PHASE_TABLES;
    cpSync(w.dataDir, dir, { recursive: true });
    process.env.OMW_PHASE_TABLES = dir;
    const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true }, time: { scale: 0 } } as never });
    if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
    t.after(() => server.close());
    on = { ...w, server }; tok = undefined;
  }
  let hi = await page(on, c, tok);
  assert.deepEqual(shows(hi['playerRecord'] as Rec, said.slice(heard)), [3, 600], 'the pack of the page that comes back');
  said.slice(heard).forEach(([ev, body], i) => c.c.sendEvent(ev, { ...body, oseq: heard + i + 1, ...(ev === 'JournalEntry' ? { stored: true } : {}) } as never));
  await until(() => c.me.oseqApplied === 3, 'the rest');
  hi = await page(on, c, hi['sessionToken'] as string);
  assert.deepEqual(shows(hi['playerRecord'] as Rec, []), [3, 600], 'and of the one after it');
  c.c.close();
  await until(() => !on.server.roster.inWorld().some((p) => p.name === 'Cael'), 'gone');
  await on.server.flush();
  const d = (await on.server.playerStore.get(c.charId))!;
  assert.deepEqual([count(d.inventory, RING), count(d.inventory, GOLD), d.journal?.['hort']], [3, 600, 50], 'the record of a page closed before its pack');
});
