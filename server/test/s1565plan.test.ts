// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1622 (finding 151): s1565 proves a party follow accepted after the leader went on lands the
// member where the trip ended. This pins, without a browser, its shape and its landing verdict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1565-party-follow-lands-at-trip-end.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

type P = { x: number; y: number; z: number };
type Mod = { landedAtTrip: (t: { cell: string; pose: P }, next: string, cellB: string, poseB: P | null) => string | null;
  FOLLOW_TTL_MS: number; NEAR: number };

test('s1565: one scenario of that id, door walk before the yes, in JOURNEY.md, TTL matches the server', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1565-/.test(f)), ['s1565-party-follow-lands-at-trip-end.mjs']);
  const s = readFileSync(FILE, 'utf8');
  // the leader goes on (door:enter) before the member answers (social:PartyFollow)
  assert.ok(s.indexOf("a.cmd('door:enter')") > 0 && s.indexOf("a.cmd('door:enter')") < s.indexOf('social:PartyFollow:'));
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1565 \| s1565-party-follow-lands-at-trip-end\.mjs \|/m);
  const m = await import(FILE) as Mod;
  const social = readFileSync(join(process.cwd(), 'src', 'core', 'social.ts'), 'utf8');
  const ttl = /FOLLOW_TTL_MS\s*=\s*([\d_]+)/.exec(social);
  assert.ok(ttl);
  assert.equal(m.FOLLOW_TTL_MS, Number(ttl[1]!.replace(/_/g, '')));
});

test("s1565: the verdict fails a landing in the leader's next cell, passes one at the trip's end", { skip }, async () => {
  const { landedAtTrip, NEAR } = await import(FILE) as Mod;
  const trip = { cell: '-3,-2', pose: { x: -21000, y: -13000, z: 400 } };
  assert.equal(landedAtTrip(trip, 'Balmora, Guild of Mages', '-3,-2', { x: -21100, y: -13050, z: 400 }), null);
  srcMatch(String(landedAtTrip(trip, 'Balmora, Guild of Mages', 'balmora, guild of mages', { x: 0, y: 0, z: 0 })), /finding 151/);
  srcMatch(String(landedAtTrip(trip, 'Balmora, Guild of Mages', '-2,-9', trip.pose)), /not the trip's cell/);
  srcMatch(String(landedAtTrip(trip, 'x', '-3,-2', { ...trip.pose, x: trip.pose.x + NEAR + 1 })), /u from/);
});
