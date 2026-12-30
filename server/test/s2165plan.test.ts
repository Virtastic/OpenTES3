// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2598: s2165's plan (the first ten minutes in pictures) without a browser: every view looks where it says, none stands
// where a chargen script opens a window, and the boots are s2145's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { srcMatch } from './srcassert';
import { journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s2165');
type Pose = { x: number; y: number; z: number; yaw: number; pitch: number };
type Scen = { VIEWS: Record<string, { cell: string; what: string; window?: string; pose?: Pose }>; plan: (b?: string[], v?: string[]) => { boots: { name: string }[]; views: string[] }; minutes: (p: unknown) => number; timeoutMs: number };

test('s2165: the views in play order, level enough to be a view, clear of the scripts that open a window', { skip: skipWithout(FILE) }, async () => {
  const m = await scenarioExports(FILE!) as unknown as Scen;
  const p = m.plan();
  assert.deepEqual(p.boots.map((b) => b.name), ['retail', 'high', 'mid', 'low']);
  assert.equal(p.views[0], 'ship-wake');
  assert.ok(m.minutes(p) * 60_000 <= m.timeoutMs, `${m.minutes(p)} min fit the time limit`);
  for (const [name, v] of Object.entries(m.VIEWS)) {
    if (!v.pose) continue;
    assert.ok(Object.values(v.pose).every(Number.isFinite), name);
    assert.ok(Math.abs(v.pose.pitch) < 35, `${name}: pitch ${v.pose.pitch}`);
  }
  const far = (n: string, x: number, y: number): number => Math.hypot(m.VIEWS[n]!.pose!.x - x, m.VIEWS[n]!.pose!.y - y);
  for (const n of ['office', 'desk']) assert.ok(far(n, 242, -111) > 100, `${n} is ${Math.round(far(n, 242, -111))} from Socucius`);
  // CharGenRaceNPC sends the dock guard here as soon as the cell runs; he may stop short, on the player's side
  for (const n of ['hatch', 'dock']) assert.ok(far(n, -8914, -73093) > 108 + 200, `${n} is ${Math.round(far(n, -8914, -73093))} from where the dock guard stops`);
  for (const n of ['hatch', 'dock', 'yard', 'street', 'strider', 'strider-deck']) for (const v of ['x', 'y'] as const) {
    const off = ((m.VIEWS[n]!.pose![v] % 8192) + 8192) % 8192;
    assert.ok(Math.min(off, 8192 - off) > 50, `${n} stands on the border of its cell`);
  }
  assert.throws(() => m.plan(['low'], ['dokc']), /unknown view dokc/);
  srcMatch(journeyText(), journeyRow('s2165'));
});

// 24 December, 65b8c54f: three pictures of the dark hold were called "not a rendered scene" for their few colours. What is asked of a room now:
// detail nearly everywhere, no one colour over half the frame. The pictures themselves are the game's and are not in the repository; their numbers are.
type Img = { width: number; height: number; data: Uint8Array };
type Diff = { sceneStats(i: Img): { colours: number; fineDominant: number; meanLum: number }; detailShare(i: Img): number; isRoom(s: object, share: number): boolean; decodePng(b: Buffer): Img };
const PIC = FILE ? join(dirname(FILE), '..', 'image-diff.mjs') : '';
const diffs = async (): Promise<Diff> => await import(pathToFileURL(PIC).href) as Diff;
const frame = (at: (x: number, y: number) => [number, number, number]): Img => {
  const width = 640, height = 316, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...at(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
};
const grain = (x: number, y: number): number => ((x * 7919 + y * 104729) % 97) / 97;

test('s2165: a dark room passes, a black, a one-coloured and a fogged frame do not', { skip: skipWithout(FILE) }, async () => {
  const m = await diffs(), room = (i: Img): boolean => m.isRoom(m.sceneStats(i), m.detailShare(i));
  for (const [name, fineDominant, meanLum, share] of [['high ship-hold', 0.1548, 29.6, 1], ['low ship-bunk', 0.2072, 22.3, 1], ['low ship-hold', 0.2433, 19, 1], ['low race, a window over it', 0.295, 18.7, 0.965]] as const)
    assert.ok(m.isRoom({ fineDominant, meanLum }, share), name);
  const wood = frame((x, y) => { const l = 10 + 22 * grain(x, y); return [l, l * 0.7, l * 0.4]; });
  assert.ok(m.sceneStats(wood).colours < 50, 'as few colours as the hold on low');
  assert.ok(room(wood), 'dark brown planks');
  const hud = (x: number, y: number): boolean => (y > 280 && x < 200) || (y < 20 && x < 210), win = (x: number, y: number): boolean => x > 160 && x < 480 && y > 50 && y < 270;
  const ink = (x: number, y: number): [number, number, number] => (grain(x, y) > 0.7 ? [200, 170, 100] : [0, 0, 0]);
  assert.ok(!room(frame(() => [0, 0, 0])), 'black');
  assert.ok(!room(frame(() => [30, 20, 12])), 'one colour');
  assert.ok(!room(frame((x, y) => (hud(x, y) ? ink(x, y) : [0, 0, 0]))), 'black behind the HUD');
  assert.ok(!room(frame((x, y) => (hud(x, y) || win(x, y) ? ink(x, y) : [6, 6, 6]))), 'black behind the HUD and a window');
  assert.ok(!room(frame((_x, y) => { const l = 60 + y / 20; return [l, l, l]; })), 'fog');
  assert.ok(!room(frame(() => [250, 250, 250])), 'white');
});

test('s2165: the pictures of a run, S2165_PICTURES=<its folder>: every room is one', { skip: !process.env.S2165_PICTURES || skipWithout(FILE) }, async () => {
  const m = await diffs(), dir = process.env.S2165_PICTURES!, { VIEWS } = await scenarioExports(FILE!) as unknown as Scen;
  const files = readdirSync(dir).filter((f) => f.endsWith('.png') && !/^-?\d+,-?\d+$/.test(VIEWS[f.slice(f.indexOf('-') + 1, -4)]!.cell));
  assert.ok(files.length > 0);
  for (const f of files) { const i = m.decodePng(readFileSync(join(dir, f))); assert.ok(m.isRoom(m.sceneStats(i), m.detailShare(i)), f); }
});
