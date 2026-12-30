// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2464, the player's own shadow, without a browser: what the pictures are judged by, and the things in the player's hands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { MW, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { srcMatch } from './srcassert';

type Rect = { x: number; y: number; w: number; h: number };
type Seen = { ground: number; far: number; hands: number };
type S = { STEPS: string[]; GROUND: Rect; FAR: Rect; HANDS: Rect; SWORD: [string, number]; TORCH: [string, number]; DOWN: number;
  brightness: (img: { width: number; height: number; data: Uint8Array }, r: Rect) => number; ownShadowSays: (step: string, off: Seen, on: Seen) => string[] };
const file = scenarioFile('s2464'), gone = skipWithout(file);
const load = async (): Promise<S> => await scenarioExports(file!) as unknown as S;

test('s2464: a shadow on the ground, nothing else in the picture, no blotch on the hands', { skip: gone }, async () => {
  const { ownShadowSays, STEPS } = await load(), off = { ground: 100, far: 120, hands: 80 };
  for (const step of STEPS.filter((s) => s !== 'towards-the-sun')) {
    assert.deepEqual(ownShadowSays(step, off, { ground: 60, far: 120.5, hands: 80 }), [], step);
    assert.match(ownShadowSays(step, off, off).join(), /no shadow on the ground/, step);
    assert.match(ownShadowSays(step, off, { ground: 60, far: 90, hands: 80 }).join(), /in the picture/, step);
  }
  assert.deepEqual(ownShadowSays('towards-the-sun', off, { ground: 100, far: 120, hands: 78 }), []);
  assert.match(ownShadowSays('towards-the-sun', off, { ground: 100, far: 120, hands: 60 }).join(), /sword and the hand/);
});

test('s2464: the shadow of somebody 130 high lies in GROUND and never reaches FAR', { skip: gone }, async () => {
  const { GROUND, FAR, DOWN, brightness } = await load();
  // The eye 125 up looks DOWN degrees down, 60 degrees from top to bottom; where in the picture is the ground so far ahead?
  const row = (ahead: number): number => 0.5 + Math.tan((Math.atan2(125, ahead) * 180 / Math.PI - DOWN) * Math.PI / 180) / (2 * Math.tan(Math.PI / 6));
  for (const elev of [35, 45, 60]) {
    const end = 130 / Math.tan(elev * Math.PI / 180);
    assert.ok(row(end) > FAR.y + FAR.h, `${elev} degrees: the head is below the far part`);
    assert.ok(row(end) < GROUND.y + GROUND.h - 0.03, `${elev} degrees: the shadow reaches into the patch`);
  }
  const img = { width: 10, height: 10, data: new Uint8Array(400).map((_, i) => (Math.floor(i / 40) >= 5 ? 200 : 0)) };
  assert.equal(Math.round(brightness(img, { x: 0, y: 0.5, w: 1, h: 0.5 })), 200);
  assert.equal(brightness(img, { x: 0, y: 0, w: 1, h: 0.5 }), 0);
});

test('s2464: the list has its row, and the sword and the torch are the game\'s', { skip: gone || (MW ? false : 'no retail data') }, async () => {
  const s = await load(), { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  srcMatch(journeyText(), journeyRow('s2464'), 'JOURNEY.md has the row');
  const found: Record<string, string> = {};
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (id === s.SWORD[0] || id === s.TORCH[0]) found[id] ??= r.type;
  }
  assert.deepEqual(found, { [s.SWORD[0]]: 'WEAP', [s.TORCH[0]]: 'LIGH' });
});
