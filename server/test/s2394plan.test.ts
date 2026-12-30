// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2394 (OT3-3518) without a browser: what counts as one death, that the old build is red, and that a silent line says and hears nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MW, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

interface Fall { waited: boolean; late: boolean; health: number; told: boolean; deaths: number; respawns: number; early: number; up: boolean }
interface Page { __omwMute?: boolean; __omwSilent?: boolean; WebSocket: { prototype: { send(d: unknown): unknown } } }
interface Scen { CELL: string; FIGHTER: string; SCRIPT: string; WAIT_S: number; serverRules: string;
  judgeFall(s: Fall): string | null; judgeOld(s: { lines: string[]; waited: boolean; low: number }): string | null }
const file = scenarioFile('s2394'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2394: one fall is one death, one wait and one respawn', { skip: gone }, async () => {
  await checkParts('s2394');
  const { judgeFall: j, serverRules, WAIT_S } = await load();
  const good: Fall = { waited: true, late: false, health: 0, told: true, deaths: 1, respawns: 1, early: 0, up: true };
  assert.equal(j(good), null);
  assert.equal(j({ ...good, waited: false, late: true }), null, 'the wait ran out before the login');
  assert.match(j({ ...good, waited: false, told: false, health: 4, deaths: 0, respawns: 0, up: false })!, /nobody said a word/, 'before OT3-3518');
  assert.match(j({ ...good, waited: false, told: false, late: true, deaths: 0, respawns: 0 })!, /nobody said a word/, 'however late');
  for (const bad of [{ waited: false }, { health: 9 }, { deaths: 2 }, { respawns: 2 }, { respawns: 0 }, { early: 30 }, { up: false }]) assert.ok(j({ ...good, ...bad }), JSON.stringify(bad));
  srcMatch(serverRules, new RegExp(`\\[rules\\][^[]*downed = false\\s+respawnDelaySeconds = ${WAIT_S}`));
});

test('s2394: an old record at 0 makes no death', { skip: gone }, async () => {
  const { judgeOld: j } = await load();
  assert.equal(j({ lines: [], waited: false, low: 4 }), null);
  for (const bad of [{ lines: ['player.death'], waited: false, low: 4 }, { lines: [], waited: true, low: 4 }, { lines: [], waited: false, low: 0 }]) assert.ok(j(bad), JSON.stringify(bad));
});

test('the silent line says nothing and hears nothing any more, and a new one speaks once it is let go', { skip: gone }, async () => {
  const { silentLine } = await import(pathToFileURL(join(dirname(file!), '_deadline.mjs')).href) as { silentLine(w: Page): void }, out: unknown[] = [], heard: unknown[] = [];
  const proto: Page['WebSocket']['prototype'] = { send(d) { out.push(d); return 1; } }, w: Page = { WebSocket: { prototype: proto } };
  const line = () => Object.assign(Object.create(proto) as Page['WebSocket']['prototype'], { onmessage: (d: unknown) => { heard.push(d); } }), sock = line();
  silentLine(w);
  assert.equal(w.__omwSilent, false, 'not before the page has said something');
  sock.send('a');
  sock.onmessage('b');
  assert.deepEqual([out, heard, w.__omwSilent], [[], [], true]);
  w.__omwMute = false;
  sock.send('c');
  assert.deepEqual(out, [], 'the old line, before it is cut');
  const next = line();
  next.send('d');
  next.onmessage('e');
  assert.deepEqual([out, heard], [['d'], ['e']]);
});

test('s2394: he stands in the tradehouse and the script is one of the game', { skip }, async () => {
  const m = await load(), { db } = await retail();
  assert.deepEqual(placesOf(db, m.FIGHTER).map((p) => p.cell), [m.CELL.toLowerCase()]);
  assert.ok(db.scripts.has(m.SCRIPT));
});
