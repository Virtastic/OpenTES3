// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1220 / OT3-1202: s1580 proves a friend's blow bleeds on the watcher's screen, on the struck side
// and at the peer's contact point, and not on spell damage or a resync. Pinned without a browser: the
// side verdict, the red counter, the contact check and the scenario's shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1580-friend-blood-contact.mjs');
const skip = existsSync(FILE) && existsSync(join(ROOT, 'wasm-build', 'image-diff.mjs')) ? false : 'wasm-build/ is not in this build context';
type H = { left: number; right: number };
const mod = async () => await import(pathToFileURL(FILE).href) as {
  isBlood: (r: number, g: number, b: number) => boolean;
  redHalves: (img: { width: number; height: number; data: Buffer }) => H;
  blowVerdict: (pre: H, post: H, side: string) => { rise: number; struck: number; far: number; sprayed: boolean; onSide: boolean };
  sideVerdict: (b: { sprayed: boolean; struck: number; far: number }[]) => { sprayed: number; ok: boolean };
  pointsIn: (t: string, tag: string) => { x: number; y: number; z: number }[];
  contactVerdict: (s: { x: number; y: number; z: number }[], c: { x: number; y: number; z: number }[]) => { d: number[]; ok: boolean };
  NEAR: number; BLOWS: number; SPOT: string;
};

test('s1580: one scenario of that id, both sides struck, both negatives, both renderers', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1580-/.test(f)), ['s1580-friend-blood-contact.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /for \(const side of \['east', 'west'\]\)/);
  srcMatch(s, /process\.env\.S1580_RENDERER \|\| process\.env\.SMOKE_GL/); // a WebGPU batch runs it on WebGPU
  srcMatch(s, /export const WEAPON = 'chitin dagger'/); // 3 to 4 a blow: the 38 health guar outlives six of them
  srcMatch(s, /assert\.ok\(spHit,/); // no blood from a spell that never landed proves nothing
  assert.ok(s.indexOf('a.cmd(`castat:') > s.indexOf("for (const side of"), 'the spell comes after the blows');
  assert.ok(s.indexOf("launchClient('bot-c'") > s.indexOf('a.cmd(`castat:'), 'the joiner comes last');
  assert.ok(s.indexOf('-pre`)') < s.indexOf('swingUntil(ctx, a'), 'a control frame before each blow');
  const m = await mod();
  assert.equal(m.SPOT, '-3514,-61750,520', 'the default spot stands by the placed guar in -1,-8 (Morrowind.esm, -3514,-61923,408)');
});

test('s1580: the red counter and the side verdict', { skip }, async () => {
  const m = await mod();
  assert.ok(m.isBlood(160, 20, 20) && !m.isBlood(120, 110, 100) && !m.isBlood(40, 0, 0));
  const w = 100, h = 100, data = Buffer.alloc(w * h * 4, 90);
  for (let y = 40; y < 60; y++) for (let x = 55; x < 65; x++) data.set([180, 20, 20, 255], (y * w + x) * 4);
  const r = m.redHalves({ width: w, height: h, data });
  assert.deepEqual(r, { left: 0, right: 200 });
  const east = m.blowVerdict({ left: 0, right: 0 }, r, 'east');
  assert.ok(east.sprayed && east.onSide);
  const west = m.blowVerdict({ left: 0, right: 0 }, r, 'west');
  assert.ok(west.sprayed && !west.onSide, 'a spray on the far side is not on the struck side');
  assert.ok(!m.blowVerdict({ left: 5, right: 5 }, { left: 10, right: 10 }, 'east').sprayed, 'a small drift is no spray');
  assert.ok(m.sideVerdict([east, east, { sprayed: false, struck: 0, far: 0 }]).ok);
  assert.ok(!m.sideVerdict([west, west, west]).ok, 'blood on the wrong side fails');
  assert.ok(!m.sideVerdict([east, { sprayed: false, struck: 0, far: 0 }, { sprayed: false, struck: 0, far: 0 }]).ok, 'one spray in three fails');
});

test('s1580: the contact check reads the log points and holds them to 30 u', { skip }, async () => {
  const m = await mod();
  assert.equal(m.NEAR, 30);
  const peer = m.pointsIn('x\n[mp] OT3-1220 hitpos 100,200,300\n[mp] OT3-1220 hitpos -5.5, 0, 12\n', '[mp] OT3-1220 hitpos');
  assert.deepEqual(peer, [{ x: 100, y: 200, z: 300 }, { x: -5.5, y: 0, z: 12 }]);
  assert.ok(m.contactVerdict([{ x: 110, y: 210, z: 300 }], peer).ok);
  assert.ok(!m.contactVerdict([{ x: 140, y: 200, z: 300 }], peer).ok, '40 u off fails');
  assert.ok(!m.contactVerdict([], peer).ok, 'no spray is no proof');
});

test('s1580 (proof 16cdd7c5): the placed guar at the spot is a mark (no net id), a netted one still is', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as { pickMarks: (na: object, nb: object, pa: object, pb: object, me: object) => { rec: string; key: string }[] };
  const guar = { x: -3514, y: -61923, z: 408, id: '0x1000123', dead: false, n: 1 };
  const me = { x: -3514, y: -61750, z: 520 };
  const placed = m.pickMarks({}, {}, { guar }, { guar }, me);
  assert.equal(placed[0]?.rec, 'guar');
  assert.equal(placed[0]?.key, '1:291');
  // Far from A, or seen as two bodies: no mark.
  assert.equal(m.pickMarks({}, {}, { guar: { ...guar, x: 9000 } }, { guar: { ...guar, x: 9000 } }, me).length, 0);
  assert.equal(m.pickMarks({}, {}, { guar }, { guar: { ...guar, id: '0x1000124' } }, me).length, 0);
  const crab = { x: -3400, y: -61800, z: 400, net: 31, dead: false, n: 1 };
  const both = m.pickMarks({ 31: 'mudcrab' }, { 31: 'mudcrab' }, { guar, mudcrab: crab }, { guar, mudcrab: crab }, me);
  assert.deepEqual(both.map((x) => x.rec), ['guar', 'mudcrab']);
});

test('s1580 (OT3-1220, proof 13): A and B are one party before the blows (an unpartied watcher keeps its own creature: the fight forks)', { skip }, () => {
  const s = readFileSync(FILE, 'utf8');
  const run = s.slice(s.indexOf('export default async function run'));
  srcMatch(run, /await partyUp\(ctx, a, \[\[b, 'bot-b'\]\]\);/);
  assert.ok(run.indexOf('partyUp(') < run.indexOf('swingUntil('), 'the party forms before the first swing');
});

test('s1580 (pass 151 follow-up): the late joiner C is invited into a party of three before it watches', { skip }, () => {
  const run = readFileSync(FILE, 'utf8');
  srcMatch(run, /await partyUp\(ctx, a, \[\[c, 'bot-c'\]\], 3\);/);
  const launch = run.indexOf("launchClient('bot-c'");
  const party = run.indexOf("partyUp(ctx, a, [[c, 'bot-c']], 3)");
  assert.ok(launch < party && party < run.indexOf('C sees the mark'), 'C parties up after launching and before its watch');
  srcMatch(readFileSync(join(DIR, '_phase.mjs'), 'utf8'), /export async function partyUp\(ctx, lead, others, size = others\.length \+ 1\)/);
});
