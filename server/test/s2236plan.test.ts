// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2236 (finding 1463) without a browser: Hroldar, his greeting, his two ways and the places are the retail file's, and its judgement on made-up walks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

interface P { x: number; y: number; z?: number }
interface Seen { s: number; x: number; y: number }
interface Scen { judge(path: Seen[], stageS: number | null, dead?: boolean): { ok?: string; fail?: string; skip?: string }; FIRST: P; SECOND: P; BESIDE: P; NEAR: number; HROLDAR: string; GREETS: string; FORT: string; SHRINE: string; VIA: string;
  WALK_MS: number; timeoutMs: number; managedPeer: boolean }
const file = scenarioFile('s2236'), gone = skipWithout(file);
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Bloodmoon.esm');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2236: what it says of a walk', { skip: gone }, async () => {
  const m = await load(), START = { x: -174776, y: 143016 };
  /** One sample a second along `points`, `units` a second; `wait` seconds at each point. */
  const way = (points: P[], wait = 3, units = 100): Seen[] => {
    const out: Seen[] = []; let s = 0;
    for (const [i, p] of points.entries()) {
      if (i) { const a = points[i - 1]!, n = Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / units); for (let k = 1; k < n; k++) out.push({ s: ++s, x: a.x + ((p.x - a.x) * k) / n, y: a.y + ((p.y - a.y) * k) / n }); }
      for (let k = 0; k < wait; k++) out.push({ s: ++s, x: p.x, y: p.y });
    }
    return out;
  };
  const whole = way([START, m.FIRST, m.SECOND]), end = whole.at(-1)!.s, half = way([START, m.FIRST], 90), third = { x: (m.FIRST.x + m.SECOND.x) / 2, y: (m.FIRST.y + m.SECOND.y) / 2 };
  assert.match(m.judge(whole, end).ok!, /on by himself/);
  assert.match(m.judge(half, null).fail!, /stands at his first halt .*finding 1463/, 'the fault itself');
  assert.match(m.judge(whole, null).fail!, /30 was never written/);
  assert.match(m.judge(half, half.at(-1)!.s).fail!, /never came to the second place.*30 was written/, '30 at the first halt is no pass');
  assert.match(m.judge(whole, end - 30).fail!, /before he was at the second place/);
  assert.match(m.judge(way([START, m.FIRST, third]), null).fail!, /left the first halt and never came/);
  assert.match(m.judge(way([START, { x: START.x, y: START.y + 400 }]), null).fail!, /never came to the first halt/);
  assert.match(m.judge(way([START, m.FIRST, third]), null, true).skip!, /killed on the way/);
  assert.match(m.judge([], null).skip!, /not seen/);
  assert.ok(Math.hypot(m.FIRST.x - m.SECOND.x, m.FIRST.y - m.SECOND.y) > 4 * m.NEAR, 'the two places are not taken for one another');
  assert.ok(m.managedPeer && m.WALK_MS + 6 * 60_000 <= m.timeoutMs);
  srcMatch(journeyText(), journeyRow('s2236'), 'JOURNEY.md has the row');
  const src = readFileSync(file!, 'utf8');
  assert.deepEqual([...src.matchAll(/stageByHook\([^)]*?, (\d+),/g)].map((x) => x[1]), ['10'], 'no hook writes 20 or 30');
});

test('s2236: Hroldar, his greeting, his two ways and the places', { skip }, async () => {
  const m = await load(), { db } = await retail();
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string } };
  const said = f.answer(f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x))), { npc: m.HROLDAR, topic: 'greeting', cell: m.FORT, state: { journal: { co_9a: 10 }, globals: { colonyside: 2 } } });
  assert.equal(said.info, m.GREETS);
  srcMatch(code(said.result!), /Journal CO_9a 20/i);
  const s = code(scriptOn(db, m.HROLDAR).text);
  const ways = [...s.matchAll(/AiEscort Player 0 (-?[\d.]+) (-?[\d.]+) (-?[\d.]+)/gi)].map((x) => [Number(x[1]), Number(x[2])]);
  assert.deepEqual(ways, [[m.FIRST.x, m.FIRST.y], [m.SECOND.x, m.SECOND.y]], 'his two escorts, in this order');
  srcMatch(s, /hroldarmove == 5 \)[\s\S]*Journal CO_9a 30/i);
  const homes = placesOf(db, m.HROLDAR);
  assert.equal(homes.length, 1);
  assert.equal(homes[0]!.cell, m.FORT);
  assert.ok(dist(homes[0]!.pos!, m.BESIDE as Required<P>) < 300);
  for (const p of [m.FIRST, m.SECOND]) assert.equal(`${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`, m.FORT, 'he never leaves the cell whose people the page lists');
  assert.ok(placesOf(db, m.VIA).some((p) => p.cell === m.SHRINE.toLowerCase()));
});
