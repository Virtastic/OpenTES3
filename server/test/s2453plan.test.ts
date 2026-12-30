// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2453 (OT3-3691, finding 2690) without a browser: its judge, how it reads the door, and that the two doors, the place behind the screens and the night are as the retail scripts have them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, dist, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, stageIsWritten } from './partsplan';

interface Scen {
  ROOM: { cell: string; quest: string; sent: number; come: number; door: string; shut: number; hallSide: P3; roomSide: P3; hides: P3; near: number; first: string; from: number; to: number };
  openSaid(pose: string | null): boolean | null; isNight(h: number): boolean; judgeNight(x: { came: boolean; after: boolean }): string | null;
}
type P3 = { x: number; y: number; z: number };
const file = scenarioFile('s2453'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2453: the night is judged only when one more click shows the reason', { skip: gone }, async () => {
  await checkParts('s2453');
  const { judgeNight: j, openSaid: o, isNight, ROOM: r } = await load();
  assert.equal(j({ came: true, after: false }), null);
  assert.match(j({ came: false, after: true })!, /after one more click on the door they did/, 'without the mend');
  assert.throws(() => j({ came: false, after: false }), /not this fault/);
  assert.equal(o(`${r.door}|0.0000|0.0000|1.5708|1152.0|64.0|0.0`), false);
  assert.equal(o(`${r.door}|0.0000|0.0000|3.1416|1152.0|64.0|0.0`), true);
  assert.equal(o(`${r.door}|0.0000|0.0000|-3.1416|1152.0|64.0|0.0`), true, 'the same turn, said the other way round');
  assert.equal(o('none'), null);
  assert.deepEqual([21, 23.9, 0, 3.9, 4.5, 12, 19.9].map(isNight), [true, true, true, true, false, false, false]);
});

test('s2453: the doors count clicks, and the scene waits for the count, the night and the hidden player', { skip }, async () => {
  const { db } = await retail(), { ROOM: r } = await load(), cell = r.cell.toLowerCase();
  const one = (id: string) => { const p = placesOf(db, id); assert.equal(p.length, 1, id); assert.equal(p[0]!.cell, cell); return p[0]!.pos!; };
  const door = one(r.door), place = one('active_assassin_unique');
  assert.ok(dist(place, r.hides) + r.near <= 192, 'wherever the snap leaves the player, it is near enough');
  assert.ok(dist(door, { ...r.hallSide, z: door[2]! }) < 200 && dist(door, { ...r.roomSide, z: door[2]! }) < 200, 'within reach of the door');
  assert.ok(r.hallSide.x > door[0]! && r.roomSide.x < door[0]!, 'A from the hall, B from the room');
  const flat = (s: string) => code(s).replace(/\s+/g, ' ').toLowerCase(), hand = flat(scriptOn(db, r.door).text), scene = flat(scriptOn(db, 'active_assassin_unique').text);
  assert.match(hand, /if \( door1open == 0 \) set door1open to 1 set "active_assassin_unique"\.doorcheck to 1 else set door1open to 0 set "active_assassin_unique"\.doorcheck to 0 endif activate/, 'clicks, not the door');
  assert.match(scene, /if \( doorcheck == 1 \) if \( getjournalindex tr_assassins < 85 \) return/);
  assert.match(scene, new RegExp(`getdistance player > 192 \\) return.*gamehour < ${r.from} \\) if \\( gamehour > ${r.to} \\) return.*journal tr_assassins ${r.come}`));
  assert.match(scene, /creepstate == 0 \).* set distancecheck to 1 set creepstate to 1 journal tr_assassins 85 elseif/, 'the stage is written in the step in which the scene begins');
  assert.match(scene, /if \( door2check == 1 \) if \( getjournalindex tr_assassins < 85 \) return/);
  assert.equal(scene.match(/door2?check/g)!.length, 4, 'declared and asked once each, both times only below 85: a door that opens later stops nothing');
  assert.match(scene, /dayspassed > "king hlaalu helseth"\.fightday/);
  assert.equal(one(r.first).length > 0, true);
  stageIsWritten(db, r.quest, r.sent);
});
