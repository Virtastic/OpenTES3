// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2186 (finding 1470) against the retail master, without a browser: he dies in the shared world, and the writ is what wants him dead.
// Where he stands and what his death writes: s2167plan.test.ts (the same writ).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { journeyRow, journeyText, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { MW } from './esmfacts';

const file = scenarioFile('s2186'), gone = skipWithout(file);
type Plan = { WRIT: { quest: string; npc: string; cell: string }; BOTS: number; SPOTS: Record<string, { x: number; y: number; z: number }>; managedPeer: boolean; timeoutMs: number };

test('s2186: on the managed peer, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!) as unknown as Plan;
  assert.equal(m.managedPeer, true);
  assert.ok(m.timeoutMs <= 15 * 60_000);
  srcMatch(journeyText(), journeyRow('s2186'), 'JOURNEY.md has the s2186 row');
});

test('s2186: the target attacks on sight, so he dies in the shared world', { skip: retailSkip(file) }, async () => {
  await retail();
  const m = await scenarioExports(file!) as unknown as Plan;
  const { fightsOf } = await import('../tools/quest-foot.mjs' as string) as { fightsOf: (f: string[]) => Map<string, number> };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  assert.ok((fightsOf(defaultContentList(MW!)).get(m.WRIT.npc) ?? 0) >= 80);
  assert.equal(m.WRIT.npc, 'odaishah yasalmibaal');
});

test('s2186: each of the three has a place of their own on the floor, beside nothing that stands there', { skip: retailSkip(file) }, async () => {
  const { db } = await retail();
  const m = await scenarioExports(file!) as unknown as Plan;
  const flat = (p: { x: number; y: number }, q: { x: number; y: number }): number => Math.hypot(p.x - q.x, p.y - q.y);
  const spots = Object.values(m.SPOTS);
  for (let i = 0; i < spots.length; i++) for (let j = 0; j < i; j++) assert.ok(flat(spots[i]!, spots[j]!) >= 75, `spots ${j} and ${i}`);
  const inside = [...db.placed.values()].filter((p) => p.cell === m.WRIT.cell.toLowerCase() && p.pos && !/^(in_ashl|active_|northmarker|light_)/.test(p.id));
  assert.ok(inside.length > 20);
  for (const s of spots) for (const p of inside) assert.ok(flat(s, { x: p.pos![0]!, y: p.pos![1]! }) > 45, `${p.id} stands ${Math.round(flat(s, { x: p.pos![0]!, y: p.pos![1]! }))} from ${JSON.stringify(s)}`);
});
