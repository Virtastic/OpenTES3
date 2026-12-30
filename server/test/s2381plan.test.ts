// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2381 (findings 2509, 2543, 2260, 2003, 2503) without a browser: what it counts in the simulator's log, where Mehra Milo's way starts and ends, and the five things the bargain takes from Karrod.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { packEvent } from '../src/proto/envelope';
import { jsToL, lserEncode } from '../src/proto/lser';
import { MW, ROOT, code, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, saysAndWrites, standsAt } from './partsplan';

type Ev = { ts: string; text?: string; times?: number };
interface Scen { MANOR: string; DANDRAS: string; BY_DANDRAS: { x: number; y: number; z: number }; hearGreetings(w: unknown): number; MEHRA: string; LIBRARY: { cell: string }; THERE_Y: number; HALFWAY_Y: number; MADE: number; weakened(e: Ev[], id: number, since: number): number; stoodUp(e: Ev[], since: number): number;
  ARRILLE: string; REFS: Record<string, number>; BRIBE: number; BRIBE_DOWN: number; likingKept(doc: unknown, who: string): string }
const file = scenarioFile('s2381'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2381: its parts, and what it counts in the log', { skip: gone }, async () => {
  await checkParts('s2381');
  const m = await load(), at = (s: number) => new Date(s * 1000).toISOString();
  const order = (s: number, id: number, more: object = {}) => ({ ts: at(s), text: `[mp] script order stat on karrod by player ${id} (karrodscript)`, ...more });
  const log = [order(1, 3), order(10, 3), order(11, 3, { times: 4 }), order(12, 31), order(12, 4), { ts: at(12), text: '[mp] script order combat on karrod by player 3 (karrodmovement)' }, { ts: at(12) }];
  assert.deepEqual([m.weakened(log, 3, 5_000), m.weakened(log, 3, 0), m.weakened(log, 4, 5_000), m.weakened([], 3, 0)], [5, 6, 1, 0]);
  const up = (s: number, who: string) => ({ ts: at(s), text: `[mp] variant c:1:2|p1 of ${who} standing up` });
  assert.equal(m.stoodUp([up(1, 'karrod'), up(9, 'karrod'), up(9, 'somebody')], 5_000), 1);
});

test('s2381: Mehra Milo starts far from where she is sent', { skip }, async () => {
  const m = await load(), { db } = await retail();
  standsAt(db, m.MEHRA, m.LIBRARY.cell, [-3, 489, -95]);
  assert.ok(489 < m.HALFWAY_Y && m.HALFWAY_Y < m.THERE_Y && m.THERE_Y < 1_730);
  saysAndWrites(db, '252108991767214832', m.MEHRA, 'a1_10_mehramilo', 10);
  saysAndWrites(db, '21168250872981731791', m.MEHRA, 'a1_10_mehramilo', 20);
});

test("s2381: Karrod's own script takes five things from him", { skip: skip || (existsSync(join(MW!, 'Tribunal.esm')) ? false : 'no Tribunal') }, async () => {
  const m = await load(), { db } = await retail();
  assert.ok(placesOf(db, 'karrod').length > 0);
  const script = code(scriptOn(db, 'karrod').text), taken = ['ShortBlade', 'Block', 'MediumArmor', 'Strength', 'Speed'].filter((s) => new RegExp(`Mod${s}\\b[\\s,"]*-\\s*\\d`, 'i').test(script));
  assert.equal(taken.length, m.MADE, taken.join(', '));
});

test('s2381: what the page is told of a forced greeting is read off the wire, on every socket', { skip: gone }, async () => {
  const m = await load(), hear: ((ev: { data: unknown }) => void)[] = [];
  const proto = { send: (_d: unknown): void => undefined }, w = { WebSocket: { prototype: proto }, WeakSet } as unknown as { __s2381told: { mine: boolean }[] };
  m.hearGreetings(w);
  const sock = () => Object.assign(Object.create(proto) as typeof proto, { addEventListener: (_: string, f: (ev: { data: unknown }) => void) => { hear.push(f); } });
  const one = sock(), two = sock();
  one.send(1); one.send(2); two.send(1);
  assert.equal(hear.length, 2, 'one listener for each socket');
  const real = (name: string, body: unknown) => { const f = packEvent(7, name, lserEncode(jsToL(body as never))); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength); };
  const body = (mine: boolean) => ({ ref: { __refnum: { index: 4242, contentFile: 2 } }, cellKey: m.MANOR, mine });
  hear[0]!({ data: 'ForcedGreeting' }); hear[0]!({ data: real('PlayerPose', body(false)) });
  assert.equal(w.__s2381told.length, 0);
  hear[0]!({ data: real('ForcedGreeting', body(false)) }); hear[1]!({ data: real('ForcedGreeting', body(true)) });
  assert.deepEqual(w.__s2381told.map((x) => x.mine), [false, true]);
});

test('s2381: Dandras stands where the two go in, and his script greets by itself', { skip: skip || (existsSync(join(MW!, 'Tribunal.esm')) ? false : 'no Tribunal') }, async () => {
  const m = await load(), { db } = await retail();
  standsAt(db, m.DANDRAS, m.MANOR, [m.BY_DANDRAS.x, m.BY_DANDRAS.y, m.BY_DANDRAS.z]);
  assert.ok(placesOf(db, 'in_mh_door_02').some((p) => p.cell === 'mournhold, royal palace: reception area'), 'the door they are sent from, their health grown');
  assert.match(code(scriptOn(db, m.DANDRAS).text), /ForceGreeting/i);
});

test('s2381: Raflod and Arrille stand in one house, and the record is asked about these two', { skip }, async () => {
  const m = await load(), { db } = await retail(), raflod = 'raflod the braggart', shop = "seyda neen, arrille's tradehouse";
  assert.deepEqual(Object.keys(m.REFS).sort(), [m.ARRILLE, raflod].sort());
  for (const who of Object.keys(m.REFS)) {
    assert.deepEqual(placesOf(db, who).map((p) => p.cell), [shop], who);
    assert.deepEqual([...db.placed].filter(([, p]) => p.id === who).map(([k]) => Number(k.split(':')[1])), [m.REFS[who]], who);
  }
  const doc = { dispositions: { [`c:${m.REFS[raflod]}:1`]: { cellKey: shop, d: 61, m: 7 }, 'c:9:1': { cellKey: shop, d: 3 } } };
  assert.equal(m.likingKept(doc, raflod), '[[61,7]]');
  assert.equal(m.likingKept(doc, m.ARRILLE), '');
  assert.equal(m.likingKept({}, raflod), '');
});

const LAYOUT = join(ROOT, 'openmw/files/data/mygui/openmw_persuasion_dialog.layout'), BOX = join(ROOT, 'openmw/apps/openmw/mwgui/dialogue.cpp');
test('s2381: the box begins at Admire, and the bribe it wants is so many below', { skip: gone || (existsSync(LAYOUT) && existsSync(BOX) ? false : 'no engine sources') }, async () => {
  const m = await load(), names = [...readFileSync(LAYOUT, 'utf8').matchAll(/type="AutoSizedButton"[^>]*name="(\w+)Button"/g)].map((x) => x[1]);
  assert.equal(names.indexOf(`Bribe${m.BRIBE}`) - names.indexOf('Admire'), m.BRIBE_DOWN);
  assert.match(readFileSync(BOX, 'utf8'), /PersuasionDialog::getDefaultKeyFocus\(\)\s*\{\s*return mAdmireButton;/);
});
