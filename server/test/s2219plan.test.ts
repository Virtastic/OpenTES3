// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2219 (finding 1851: one friend is seen by Taren Andoren, the other is not). Without a browser: that a run in which nobody was
// seen, or both were, is not judged, that a FAIL says what he did, and that the distances and places are those of his script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, journeyRow, journeyText, retail, retailSkip, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s2219'), skip = skipWithout(FILE);
type At = { x: number; y: number };
type Run = { caught: boolean; slip: boolean; bNearest: number; bStage: number | null; path: At[]; last: number };
type Mod = { Q: string; TAREN: string; START: number[]; SEEN: number; NEAR: number; FAR: number; MEETING: [number, number];
  behindHim(path: At[], at: At, gap: number): At | undefined; judge(r: Run): [string, string] };
const load = async () => await import(FILE!) as Mod;

test('s2219: what is judged, and what a FAIL says', { skip }, async () => {
  const m = await load(), [mx, my] = m.MEETING;
  const good: Run = { caught: true, slip: true, bNearest: 610, bStage: 30, path: [{ x: -550, y: -1581 }, { x: mx, y: my }], last: 700 };
  const says = (r: Partial<Run>) => m.judge({ ...good, ...r });
  assert.equal(says({})[0], 'ok');
  for (const r of [{ caught: false }, { bNearest: 480 }, { bNearest: 480, bStage: 110 }, { slip: false }, { bNearest: Number.NaN }]) assert.equal(says(r)[0], 'skip', JSON.stringify(r));
  assert.match(says({ bStage: 110, slip: false }).join(' '), /^bad .*went wrong with it/, 'a build without the fix writes no slip line');
  assert.match(says({ bStage: 20, path: [{ x: -550, y: -1581 }, { x: -550, y: -1590 }] }).join(' '), /^bad .*stands still/);
  assert.match(says({ bStage: 20, path: [{ x: -550, y: -1581 }, { x: 200, y: -900 }] }).join(' '), /^bad .*went elsewhere/);
  assert.match(says({ bStage: 20 }).join(' '), /^bad .*came to the meeting/);
  assert.match(says({ bStage: 20, path: [] }).join(' '), /^bad .*no taren andoren/);
  assert.deepEqual(m.behindHim([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 600, y: 0 }], { x: 1000, y: 0 }, 700), { x: 300, y: 0 });
});

test('s2219: the server line it waits for, and its row in JOURNEY.md', { skip }, () => {
  const src = readFileSync(join(ROOT, 'server', 'src', 'core', 'quests.ts'), 'utf8');
  assert.ok(src.includes("log('info', 'quest.party_credit_slip', { questId, index: idx, have, from: player.name, to: m.name })"));
  assert.match(journeyText(), journeyRow('s2219'));
});

test('s2219: the distances and the meeting are those of his script', { skip: retailSkip(FILE) }, async () => {
  const m = await load(), { db } = await retail(), body = db.scripts.get('tarenscript')!;
  assert.match(body, /GetDistance Player > 500[\s\S]*GetDistance Player < 1024[\s\S]*Journal "MS_Adulterer" 20/i);
  assert.match(body, /GetDistance Player <= 500[\s\S]*ForceGreeting/i);
  assert.match(body, new RegExp(`AiTravel ${m.MEETING[0]}, ${m.MEETING[1]},[\\s\\S]*Journal "MS_Adulterer" 30`, 'i'));
  assert.ok(m.SEEN === 500 && m.NEAR > m.SEEN && m.FAR < 1024);
  const him = [...db.placed.values()].find((p) => p.id.toLowerCase() === m.TAREN) ?? db.placed.get(m.TAREN);
  if (him?.pos) { const d = Math.hypot(him.pos[0]! - m.START[0]!, him.pos[1]! - m.START[1]!); assert.ok(d > m.SEEN && d < 1024, `${Math.round(d)} units from him at the start`); }
});
