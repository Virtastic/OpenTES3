// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2403 (OT3-3537) without a browser: what is red without the mend, when nothing is judged, and that the rooms and the script's hours are the game's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

interface Bars { hp: number; mp: number }
interface Morning { man: Bars; page: Bars; record: Bars; known: boolean; bounty: number; again?: boolean }
interface Cut { before: boolean; cut: number; closed?: number; turned: number; opened: number; heard: number[] }
interface Scen { HOUSE: { cell: string; via: string }; START: { cell: string; who: string }; PAST_MS: number; LEVEL: number; SCRIPT: string; NIGHT: number; DAY: number; EARLY: number;
  judgeMorning(m: Morning): string | null; missed(c: Cut): string | null; wholeHours(now: number, to: number): number }
const file = scenarioFile('s2403'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2403: the morning is judged by the maxima, the globals and the bounty', { skip: gone }, async () => {
  await checkParts('s2403');
  const { judgeMorning: j, LEVEL } = await load();
  assert.ok(LEVEL > 1, 'at level 1 the server mends the maximum itself');
  const man = { hp: 400, mp: 80 }, good: Morning = { man, page: man, record: man, known: false, bounty: 0 };
  assert.equal(j(good), null);
  const half = { hp: 200, mp: 80 };
  assert.equal(j({ ...good, page: half, record: half }), 'maximum health 200 on the page and 200 in the record, 400 before', 'without the mend: the health and nothing else');
  assert.equal(j({ ...good, again: true }), 'made the wolf again after the reconnect', 'without the mend, seen by nobody');
  assert.match(j({ ...good, again: true, known: true, bounty: 1000 })!, /^made the wolf again .*; a known werewolf; a bounty of 1000$/);
  for (const bad of [{ record: half }, { page: half }, { page: { hp: 400, mp: 0 } }, { known: true }, { bounty: 1000 }, { page: { hp: 800, mp: 80 } }]) assert.ok(j({ ...good, ...bad }), JSON.stringify(bad));
});

test('s2403: judged only when the change fell into the cut', { skip: gone }, async () => {
  const { missed, wholeHours, NIGHT, DAY, EARLY, PAST_MS } = await load();
  assert.ok(PAST_MS >= 10_000, 'the server\'s clock may be 4 s behind the page');
  const good: Cut = { before: true, cut: 100, closed: 101, turned: 120, opened: 121, heard: [130] };
  assert.equal(missed(good), null);
  for (const bad of [{ before: false }, { closed: undefined }, { turned: 0 }, { closed: 125 }, { turned: 122 }, { heard: [] }, { heard: [110, 130] }]) assert.ok(missed({ ...good, ...bad }), JSON.stringify(bad));
  for (const [now, to, by] of [[10, NIGHT - EARLY, 10], [20.5, NIGHT - EARLY, 0], [20.95, NIGHT - EARLY, 23], [22.3, DAY - EARLY, 7], [5.2, DAY - EARLY, 0]] as const) assert.equal(wholeHours(now, to), by, `${now} -> ${to}`);
});

test('s2403: the house is empty, Canodia is at home, the script turns at 21 and after 6', { skip }, async () => {
  const { db } = await retail(), { HOUSE, START, SCRIPT, NIGHT, DAY } = await load();
  const [home, more] = placesOf(db, START.who);
  assert.ok(home && !more && home.cell === START.cell.toLowerCase(), `${START.who} at ${home?.cell}`);
  assert.ok(placesOf(db, HOUSE.via).some((p) => p.cell === HOUSE.cell.toLowerCase()), HOUSE.via);
  const script = [...db.scripts].find(([n]) => n.toLowerCase() === SCRIPT.toLowerCase());
  assert.ok(script, SCRIPT);
  const text = code(String(script[1]));
  srcMatch(text, new RegExp(`GameHour\\s*<\\s*${NIGHT}\\b`, 'i'));
  srcMatch(text, new RegExp(`GameHour\\s*>\\s*${DAY}\\b`, 'i'));
  srcMatch(text, /BecomeWerewolf/i);
  srcMatch(text, /UndoWerewolf/i);
});
