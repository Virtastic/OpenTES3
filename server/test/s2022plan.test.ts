// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2022 reloads the page between an ask and its answer (findings 913, 915). Without a browser, this pins the moment, what
// counts as half a brew, and what the scenario takes from Morrowind.esm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, journeyRow, journeyText, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s2022');
const gone = skipWithout(FILE), skip = retailSkip(FILE);
type Pack = { herbs: number[]; potions: number };
type M = { managedPeer: boolean; serverEnv: Record<string, string>; CLAIMS: Record<string, string>; RTT_MS: number; LEAVE_MS: number; TOO_LATE_MS: number;
  CELL: string; MORTAR: string; HERBS: string[]; POTION: string; LYING: string[]; SPEAKER: string;
  leaveAfter(w: unknown, name: string, ms: number): number; brewWrong(was: Pack, now: Pack): string };
const load = async () => await scenarioExports(FILE!) as unknown as M;

test('s2022: a JOURNEY.md row, three findings, and a reload between the ask and the answer', { skip: gone }, async () => {
  const m = await load();
  assert.equal(m.managedPeer, true);
  srcMatch(journeyText(), journeyRow('s2022'), 'JOURNEY.md has the row');
  assert.deepEqual(Object.keys(m.CLAIMS), ['913', '914', '915']);
  assert.equal(Number(m.serverEnv.OMWMP_NET_DELAY_MS), m.RTT_MS);
  assert.ok(m.LEAVE_MS > m.RTT_MS / 2 + 50 && m.LEAVE_MS < m.TOO_LATE_MS && m.TOO_LATE_MS < m.RTT_MS);
});

const frame = (name: string) => {
  const b = Buffer.alloc(7 + name.length + 3, 'x');
  b[6] = name.length; b.write(name, 7, 'latin1');
  return new Uint8Array(b);
};
test('s2022: the page leaves once, after the named frame went out', { skip: gone }, async () => {
  const m = await load();
  const sent: unknown[] = [], timers: [() => void, number][] = [], kept = new Map<string, string>([['s2022', 'old']]);
  let reloads = 0;
  const w = { WebSocket: { prototype: { send: (d: unknown) => { sent.push(d); } } }, performance: { now: () => 5 }, setTimeout: (f: () => void, ms: number) => { timers.push([f, ms]); },
    sessionStorage: { setItem: (k: string, x: string) => { kept.set(k, x); }, removeItem: (k: string) => { kept.delete(k); } }, location: { reload: () => { reloads++; } } };
  m.leaveAfter(w, 'RecordCreate', m.LEAVE_MS);
  assert.equal(kept.size, 0, 'nothing left of an earlier reload');
  for (const d of ['RecordCreate', frame('PlayerInventory'), frame('RecordCreateX')]) w.WebSocket.prototype.send(d);
  assert.equal(timers.length, 0);
  w.WebSocket.prototype.send(frame('RecordCreate')); w.WebSocket.prototype.send(frame('RecordCreate'));
  assert.equal(sent.length, 5, 'every frame went out');
  assert.deepEqual(timers.map((t) => t[1]), [m.LEAVE_MS]);
  timers[0]![0]();
  assert.equal(reloads, 1);
  assert.equal(JSON.parse(kept.get('s2022')!).name, 'RecordCreate');
});

test('s2022: half a brew is wrong, a whole one and none are right', { skip: gone }, async () => {
  const m = await load(), was = { herbs: [3, 3], potions: 1 };
  assert.equal(m.brewWrong(was, was), '');
  assert.equal(m.brewWrong(was, { herbs: [2, 2], potions: 2 }), '');
  for (const now of [{ herbs: [2, 2], potions: 1 }, { herbs: [3, 3], potions: 2 }, { herbs: [2, 3], potions: 2 }, { herbs: [1, 1], potions: 3 }]) assert.notEqual(m.brewWrong(was, now), '', JSON.stringify(now));
});

test('s2022: Morrowind.esm has the shared effect, the two things that lie there unowned, and the speaker', { skip }, async () => {
  const m = await load();
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const effects: number[][] = [], here = new Map<string, boolean>(); // id -> owned
  let mortar = false;
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'APPA' && id === m.MORTAR) mortar = true;
    if (r.type === 'INGR' && m.HERBS.includes(id)) effects.push([0, 1, 2, 3].map((i) => sub(r, 'IRDT')!.readInt32LE(8 + 4 * i)));
    if (r.type !== 'CELL' || id !== m.CELL.toLowerCase()) continue;
    let cur = '';
    for (const [t, d] of r.subs.slice(1)) {
      if (t === 'NAME') { cur = zstr(d).toLowerCase(); here.set(cur, false); } else if (cur && (t === 'ANAM' || t === 'CNAM')) here.set(cur, true);
    }
  }
  assert.ok(mortar);
  assert.equal(effects.length, 2);
  assert.deepEqual(effects.map((e) => e[0]), [77, 77], 'Restore Fatigue is the first effect of both');
  for (const id of [...m.LYING, m.SPEAKER]) assert.equal(here.get(id), false, `${id} is there, owned by nobody`);
});
