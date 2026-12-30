// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2470 (OT3-3545, OT3-3705, OT3-3542) without a browser: its parts, its silent line, and the times it waits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { ROOT, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';
import { expireSoldStock } from '../src/core/worldstate';
// @ts-expect-error a plain .mjs tool module
import { newState, collect, finish } from '../tools/quest-items.mjs';

interface Sock { readyState: number; onmessage: (e: unknown) => void; send(d: unknown): unknown }
interface Scen {
  quietAfter(w: object, name: string): number;
  SHOWN_MS: number; SILENT_MS: number; SHOP: { index: string; common: string; days: number };
}
const file = scenarioFile('s2470'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;
const frame = (name: string, mark: number): Uint8Array => Uint8Array.from([0, 0, 0, 0, 0, 0, name.length, ...Buffer.from(name), mark]);

test('s2470: its parts', { skip: gone }, async () => { await checkParts('s2470'); });

test('s2470: the line falls silent behind the blow, and hands everything on in its order', { skip: gone }, async () => {
  const { quietAfter } = await load(), sent: unknown[] = [], heard: unknown[] = [];
  class WS { readyState = 1; onmessage = (e: unknown): void => { heard.push(e); }; send(d: unknown): void { sent.push(d); } }
  const w = { WebSocket: WS } as { WebSocket: typeof WS; __omwQuiet?: number; __omwSpeak?: () => string; __omwOpen?: () => boolean }, s: Sock = new WS();
  const marks = (): unknown[] => sent.map((d) => (typeof d === 'string' ? d : (d as Uint8Array).at(-1)));
  quietAfter(w, 'CombatHit');
  s.send(frame('Move', 1)); s.onmessage(1);
  assert.equal(w.__omwQuiet, 0);
  s.send(frame('CombatHit', 2)); // the blow itself goes out
  assert.ok(w.__omwQuiet! > 0);
  assert.equal(w.__omwOpen!(), true);
  s.readyState = 3;
  assert.deepEqual([w.__omwOpen!(), w.__omwSpeak!()], [false, 'the line is gone (3)'], 'the page has hung up');
  s.readyState = 1;
  const reused = frame('Move', 3);
  s.send(reused); reused.fill(0); // the engine uses its buffer again
  s.send('text'); s.onmessage(2); s.onmessage(3);
  assert.deepEqual([marks(), heard], [[1, 2], [1]]);
  assert.equal(w.__omwSpeak!(), 'ok 2');
  assert.deepEqual([marks(), heard], [[1, 2, 3, 'text'], [1, 2, 3]]);
  s.send(frame('CombatHit', 4)); s.onmessage(4);
  assert.deepEqual([marks(), heard], [[1, 2, 3, 'text', 4], [1, 2, 3, 4]], 'it falls silent once');
});

test('s2470: the silence is longer than the server shows a death, and shorter than the page waits', { skip: gone }, async () => {
  const { SHOWN_MS, SILENT_MS } = await load();
  srcMatch(readFileSync(join(ROOT, 'server/src/core/worldstate.ts'), 'utf8'), new RegExp(`DEATH_SHOW_MS = ${String(SHOWN_MS).replace(/(\d)(?=(\d{3})+$)/g, '$1_?')}`), 'how long a death is shown');
  assert.ok(SILENT_MS >= SHOWN_MS + 1_000);
  const net = join(ROOT, 'openmw/files/data/scripts/mp/net.lua');
  if (!existsSync(net)) return; // server/ alone
  const s = Number(/^local LIVENESS_SECONDS = ([\d.]+)/m.exec(readFileSync(net, 'utf8'))?.[1]);
  assert.ok(SILENT_MS <= s * 1000 - 2_000, `after ${s} s without a word the page dials anew by itself`);
});

test('s2470: two restocks clear out the coin, and the index too unless the list keeps it', { skip: gone }, async () => {
  const { SHOP } = await load();
  assert.ok(SHOP.days * 24 > 24, 'each absence brings one restock');
  const left = (keep: (id: string) => boolean): string[] => {
    const items = [{ id: SHOP.index, n: 1 }, { id: SHOP.common, n: 1 }];
    const one = expireSoldStock(items, [], undefined, keep);
    assert.equal(one.removed, 0, 'the first restock leaves both');
    expireSoldStock(items, [], one.seen, keep);
    return items.map((i) => i.id);
  };
  assert.deepEqual(left(() => false), []);
  assert.deepEqual(left((id) => id === SHOP.index), [SHOP.index]);
});

test('s2470: the retail tables keep the index and not the coin', { skip: retailSkip(file) || (existsSync(join(MW!, 'Bloodmoon.esm')) ? false : 'no Bloodmoon.esm') }, async () => {
  const { SHOP } = await load(), st = newState();
  const { readRecords } = await import('../tools/esm-reader.mjs' as string) as { readRecords(f: string): Iterable<never> };
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const rec of readRecords(join(MW!, f))) collect(st, rec);
  const { soldKept } = finish(st) as { soldKept: string[] };
  assert.ok(!soldKept.includes(SHOP.common), `${SHOP.common} would never be cleared out: no control`);
  const src = join(ROOT, 'server/tools/quest-items.mjs');
  if (readFileSync(src, 'utf8').includes('of state.asking) if (!')) assert.ok(soldKept.includes(SHOP.index));
});
