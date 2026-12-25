// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2241 (findings 2067, 2412, 1602) without a browser: the people, places, lines and scripts it stands on are the retail files', and which of its parts are played.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTLE_MS } from '../src/core/opentakes';
import { srcMatch } from './srcassert';
import { MW, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

type P = { x: number; y: number; z: number };
interface Scen {
  FIRST: { quest: string; given: number; asked: number; joined: number; ordered: number; orders: string };
  WAY: { cell: string; via: string; who: string; topic: string; info: string };
  CUBE: { quest: string; sent: number; took: number; cell: string; via: string; rec: string; at: P; guard: string; guardAt: P; other: string; FINAL_MS: number };
  GARES: { quest: string; sent: number; says: number; topic: string; info: string; cell: string; via: string; rec: string; at: P; far: P };
  ORDER: number[]; CLAIMS: Record<string, string>; LIMIT_MS: Record<string, number>; PARTS: Record<string, unknown>; timeoutMs: number; managedPeer: boolean; serverRules: string;
  wantedOf(only?: string): number[]; countSends(w: unknown): number; marksOf(tag: string): { a: number; b: number };
}
const file = scenarioFile('s2241'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2241: which parts are played, and for how long', { skip: gone }, async () => {
  const m = await load();
  assert.deepEqual([m.wantedOf(undefined), m.wantedOf('1602, 2067')], [m.ORDER, [2067, 1602]]);
  assert.throws(() => m.wantedOf('2068'), /one or more of/);
  for (const o of [m.CLAIMS, m.LIMIT_MS, m.PARTS]) assert.deepEqual(Object.keys(o).map(Number).sort(), [...m.ORDER].sort());
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs, 'no part takes the time of the next');
  const marks = ['s41way', 's41box', 's41gar'].flatMap((t) => Object.values(m.marksOf(t)));
  assert.equal(new Set(marks).size, 6, 'one store for all parts: docByGlobal gives a record only when nobody else has its mark');
  assert.throws(() => m.marksOf('s41'), /no marks/);
  srcMatch(m.serverRules, /scriptClasses = true[\s\S]*partyCredit = "adjacent"/);
  srcMatch(journeyText(), journeyRow('s2241'), 'JOURNEY.md has the row');
});

test('s2241: the page counts what it sends, and sends it', { skip: gone }, async () => {
  const m = await load(), out: unknown[] = [];
  class WebSocket { send(d: unknown): void { out.push(d); } }
  const w = { WebSocket } as { WebSocket: typeof WebSocket; __s2241?: Record<string, number> };
  const s = new WebSocket(), name = 'ObjectTakeRequest', frame = (type: number) => new Uint8Array([type, 0, 1, 0, 0, 0, name.length, ...Buffer.from(name), 9]);
  m.countSends(w);
  s.send(frame(2)); s.send(frame(2).buffer); s.send(frame(9)); s.send('text');
  assert.equal(out.length, 4);
  assert.deepEqual({ ...w.__s2241 }, { [name]: 2 });
});

test('s2241: the box waits longer than the server does before it writes a click down for good', { skip: gone }, async () => {
  assert.ok((await load()).CUBE.FINAL_MS > SETTLE_MS + 2_000);
});

test('s2241: the people, the box and the anchors are where it looks for them', { skip }, async () => {
  const m = await load(), { db } = await retail();
  for (const [rec, cell, p] of [[m.CUBE.rec, m.CUBE.cell, m.CUBE.at], [m.CUBE.guard, m.CUBE.cell, m.CUBE.guardAt], [m.GARES.rec, m.GARES.cell, m.GARES.at]] as const) {
    const [home, more] = placesOf(db, rec);
    assert.ok(home && !more && home.cell === cell.toLowerCase() && dist(home.pos!, p) < 10, `${rec} at ${home?.cell} ${home?.pos}`);
  }
  assert.ok(placesOf(db, m.WAY.who).some((p) => p.cell === m.WAY.cell.toLowerCase()));
  assert.ok(placesOf(db, m.CUBE.other).length > 0, 'a thing the game has');
  for (const x of [m.WAY, m.CUBE, m.GARES]) assert.equal(placesOf(db, x.via).filter((p) => p.cell === x.cell.toLowerCase()).length, 1, `${x.via} in ${x.cell}`);
});

test('s2241: the lines and scripts it plays', { skip }, async () => {
  const m = await load(), { db } = await retail(), { FIRST: F, WAY: W, CUBE: C, GARES: G } = m;
  const line = (topic: string, id: string, who: string, writes: RegExp): void => {
    const i = infoOf(db, topic, id);
    assert.ok(i, `${topic} ${id}`);
    assert.equal(i.actor?.toLowerCase(), who, `${topic} ${id} is said by`);
    srcMatch(code(i.result ?? ''), writes);
  };
  const journal = (q: string, n: number): RegExp => new RegExp(`Journal,?\\s*"?${q}"?,?\\s*${n}\\b`, 'i');
  line(W.topic, W.info, W.who, journal(F.quest, F.asked));
  line('orders', F.orders, 'caius cosades', journal(F.quest, F.ordered));
  line(G.topic, G.info, G.rec, journal(G.quest, G.says));
  srcMatch(code(scriptOn(db, G.rec).text), /OnDeath == 1[\s\S]*Journal A2_2_6thHouse 50/i);
  srcMatch(code(scriptOn(db, G.rec).text), /GetDistance Player < 1000[\s\S]*ForceGreeting/i, 'he speaks first, and is asked in that window');
  assert.ok(dist([G.far.x, G.far.y, G.far.z], G.at) > 2_000 && dist([G.far.x, G.far.y, G.far.z], G.at) < 4_096, 'the first stop: too far for his greeting and his eyes, near enough for the simulator to hold him');
  srcMatch(code(scriptOn(db, C.rec).text), new RegExp(`GetJournalIndex ${C.quest} >= ${C.sent} \\)\\s*journal ${C.quest} ${C.took}\\s*set doOnce to 1\\s*Activate`, 'i'));
});
