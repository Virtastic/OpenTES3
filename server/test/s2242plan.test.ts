// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2242 (OT3-3506) and the short form of s2066 (OT3-3047) without a browser: how "a scene behind" is read from a record, and where the short form ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';
import { MW, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';

interface Scen { trackerOf(d: unknown): Record<string, number> | null; sceneOf(v: Record<string, number> | null): number | null; behind(stage: number, scene: number | null): boolean; night(h: number): boolean; ready(x: { hp: number; deaths: number; place: string | null }): boolean; placeOf(p: { x: number; y: number } | null): string | null; PLACES: Record<string, number[]>; managedPeer: boolean; serverRules: string }
const file = scenarioFile('s2242'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;
const doc = (vars: Record<string, number>) => ({ memberVars: { '-22,23': { 'c:1:3': { doonce: 1 }, 'c:2:3': vars } } });

test('s2242: the scene a halted script keeps is read from statereset, a running one from state', { skip: gone }, async () => {
  const m = await load(), scene = (v: Record<string, number>) => m.sceneOf(m.trackerOf(doc(v)));
  assert.equal(scene({ State: -1, StateReset: 20, SattirDone: 1 }), 20);
  assert.equal(scene({ state: 30, statereset: 0 }), 30);
  assert.equal(scene({ statereset: 0 }), 0, 'a local that is not kept is 0');
  assert.equal(m.trackerOf({ memberVars: { x: { y: { doonce: 1 } } } }), null);
  assert.equal(m.sceneOf(m.trackerOf(null)), null);
});

test('s2242: behind = the journal has passed the stage the script still asks for', { skip: gone }, async () => {
  const m = await load();
  for (const [stage, scene] of [[50, 20], [55, 20], [60, 20], [70, 50], [80, 20]] as const) assert.ok(m.behind(stage, scene), `${stage} at scene ${scene}`);
  for (const [stage, scene] of [[45, 20], [60, 50], [60, 60], [70, 80], [100, 20], [60, null]] as const) assert.ok(!m.behind(stage, scene), `${stage} at scene ${scene}`);
});

test('s2242: the hunt lasts from 21 to 6', { skip: gone }, async () => {
  const m = await load();
  assert.deepEqual([20.9, 21, 23.9, 0, 5.9, 6, 12].map((h) => m.night(h)), [false, true, true, true, true, false, false]);
});

test('s2242: B goes on alone with the health of before the login, or nothing is judged', { skip: gone }, async () => {
  const m = await load();
  // As played: 6fdbbb6f9 (he went on from the second stop), 583dfd775 (3,104 units from it), and the end of the third way.
  assert.deepEqual([{ x: -172091, y: 193469 }, { x: -172119, y: 193565 }, { x: -172076, y: 196573 }, { x: -172008, y: 195049 }, { x: -172855, y: 191164 }, null].map((p) => m.placeOf(p)),
    ['the second stop', 'the second stop', 'his first place', null, null, null]);
  for (const place of Object.keys(m.PLACES)) assert.ok(m.ready({ hp: 510, deaths: 0, place }), place);
  for (const x of [{ hp: 30, deaths: 0, place: 'his first place' }, { hp: 510, deaths: 1, place: 'his first place' }, { hp: 510, deaths: 0, place: null }]) assert.ok(!m.ready(x), JSON.stringify(x));
  srcMatch(readFileSync(file!, 'utf8'), /const c = await joinFresh\(ctx, 'par-b', boot\)[\s\S]*maxHp\[c\.name\] = await toughen\(ctx, c, 8\)[\s\S]*'the third walk/); // not ||=: the name is the one of the first login
});

test('s2242: his first place is where the files put him', { skip: gone || (MW ? false : 'no retail data') }, async () => {
  const [home] = placesOf((await retail()).db, 'rolf long-tooth'), [x, y] = (await load()).PLACES['his first place'] as [number, number];
  assert.ok(home && Math.hypot(home.pos![0]! - x, home.pos![1]! - y) < 60, `${home?.cell} ${JSON.stringify(home?.pos)}`);
});

test('s2242: trackerScript is as the scenario reads it: it asks for exactly 45 and 60, and halts into statereset', { skip: gone || (MW ? false : 'no retail data') }, async () => {
  const { db } = await retail(), s = [...db.scripts].find(([n]) => n.toLowerCase() === 'trackerscript')?.[1] ?? '';
  assert.ok(s, 'the scanner reads trackerScript');
  for (const re of [/GetJournalIndex BM_BearHunt1 == 45/i, /GetJournalIndex BM_BearHunt1 == 60/i, /set statereset to state/i]) assert.match(s, re);
});

test('s2242: managed peer, script classes, the shipped party rule, a row in JOURNEY.md', { skip: gone }, async () => {
  const m = await load();
  assert.ok(m.managedPeer);
  srcMatch(m.serverRules, /scriptClasses = true/); srcMatch(m.serverRules, /partyCredit = "adjacent"/);
  srcMatch(journeyText(), journeyRow('s2242'), 'JOURNEY.md has the row');
});

test('s2066: the short form ends with stage 50, leaves nothing out before it, and is off by itself', { skip: skipWithout(scenarioFile('s2066')) }, async () => {
  const { SPEC, STEPS } = await scenarioExports(scenarioFile('s2066')!) as unknown as { SPEC: { short: boolean; steps: { stage?: number }[] }; STEPS: { stage?: number }[] };
  assert.equal(SPEC.short, process.env.S2066_SHORT === '1');
  const cut = STEPS.slice(0, STEPS.findIndex((s) => s.stage === 50) + 1);
  assert.deepEqual(cut.map((s) => s.stage ?? 0), [0, 15, 25, 30, 40, 0, 45, 50]);
  if (SPEC.short) assert.equal(SPEC.steps.length, cut.length); else assert.equal(SPEC.steps.length, STEPS.length);
});
