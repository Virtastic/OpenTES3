// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2413 (things of the first day) without a browser: its parts, its judge and its counter of frames, where its things lie on the retail files, and that the cells it resets are beside Seyda Neen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, dist, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

interface Scen {
  NEEDS: object; EXTRA: number[]; NEXT: string[]; FINAL_MS: number; OTHER: string;
  OFFICE: { cell: string; at: { x: number; y: number; z: number }; basket: string; put: string; lay: string };
  MASK: { cell: string; rec: string; blessing: string }; CUP: { cell: string; rec: string; at: { x: number; y: number; z: number }; pick: number };
  judgeKept(have: Record<string, { page: number; record: number }>): string | null; countArrivals(w: unknown, name: string): number;
}
const file = scenarioFile('s2413'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const src = (f: string): string => readFileSync(join(process.cwd(), 'src', f), 'utf8');

test('s2413: its parts, all played in every sweep', { skip: gone }, async () => {
  const m = await checkParts('s2413') as unknown as Scen;
  assert.deepEqual([m.EXTRA, m.NEEDS], [[], {}]);
  assert.ok(m.FINAL_MS > 10_000, 'a click is final ten seconds after it');
});

test('s2413: one of each is wanted, for the page and for the server', { skip: gone }, async () => {
  const { judgeKept } = await scenarioExports(file!) as unknown as Scen;
  assert.equal(judgeKept({ a: { page: 1, record: 1 }, b: { page: 1, record: 1 } }), null);
  for (const b of [{ page: 0, record: 0 }, { page: 1, record: 0 }, { page: 2, record: 1 }]) assert.match(judgeKept({ a: { page: 1, record: 1 }, b })!, /b: /);
});

test('s2413: only frames of that name are counted, on every socket the page sends on', { skip: gone }, async () => {
  const { countArrivals } = await scenarioExports(file!) as unknown as Scen;
  type On = (ev: { data: unknown }) => void;
  class Sock { on: On[] = []; addEventListener(_: string, f: On): void { this.on.push(f); } send(): void { /* nothing */ } }
  const w: Record<string, unknown> = { WebSocket: Sock }, frame = (name: string): ArrayBuffer => Uint8Array.from([2, 0, 1, 0, 0, 0, name.length, ...Array.from(name, (c) => c.charCodeAt(0)), 9]).buffer;
  countArrivals(w, 'CellSnapshotReplace');
  for (const s of [new Sock(), new Sock()]) {
    s.send(); s.send();
    assert.equal(s.on.length, 1);
    for (const data of ['text', frame('CellSnapshotReplace'), frame('WorldCellState'), frame('CellSnapshotReplaced')]) s.on[0]!({ data });
  }
  assert.equal(w['__s2413in'], 2);
});

test('s2413: the server has the door it knocks at, and sends the picture it waits for', { skip: gone }, async () => {
  const { NEXT } = await scenarioExports(file!) as unknown as Scen;
  srcMatch(src('server.ts'), /case 'resetCell':\s*await m7\.resetCellNow\(target\)/);
  srcMatch(src('core/m7.ts'), /resetCellNow\([\s\S]{0,900}sendCellSnapshot\(cellKey/);
  srcMatch(src('core/worldstate.ts'), /'CellSnapshotReplace'/);
  srcMatch(src('core/worldstate.ts'), /refuseDrop\([^\n]*\n\s*player\.peer\.sendEvent\('ObjectSpawnRefused'/);
  srcMatch(src('core/worldstate.ts'), /'world\.kept_clicks_returned'/);
  for (const k of NEXT) { const [x, y] = k.split(',').map(Number); assert.equal(Math.max(Math.abs(x! + 2), Math.abs(y! + 9)), 1, k); }
});

test('s2413: the basket, the mask and the cup are where it looks for them, and their scripts do what it waits for', { skip }, async () => {
  const { OFFICE, MASK, CUP } = await scenarioExports(file!) as unknown as Scen, { db } = await retail();
  const near = (rec: string, cell: string): number[] => { const p = placesOf(db, rec).filter((x) => x.cell === cell.toLowerCase()); assert.ok(p.length, `${rec} in ${cell}`); return p[0]!.pos!; };
  assert.ok(near(OFFICE.basket, OFFICE.cell) && near(MASK.rec, MASK.cell));
  assert.ok(dist(near(CUP.rec, CUP.cell), CUP.at) < 500);
  srcMatch(code(scriptOn(db, MASK.rec).text), new RegExp(`OnActivate[\\s\\S]*Cast "?${MASK.blessing}"?,? Player`, 'i'));
  srcMatch(code(scriptOn(db, CUP.rec).text), new RegExp(`button == ${CUP.pick} \\)\\s*Activate`, 'i'));
});
