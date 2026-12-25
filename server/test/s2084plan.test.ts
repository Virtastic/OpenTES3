// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1113: s2084 opens the one swinging door of a Vivec shop. Holds its numbers to the retail data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2084-door-swings-past-an-idle-player.mjs');

test('s2084: the door stands where the scenario says, and the players stand in and out of its reach', { skip: !MW || !existsSync(FILE) }, async () => {
  const s = await import(FILE) as { ROOM: string; DOOR: { id: string; x: number; y: number; z: number };
    FAR: Record<'a' | 'b', { x: number; y: number }>; SIDES: { x: number; y: number }[] };
  const refs = (await morrowind()).refs.filter((r) => r.cell.toLowerCase() === s.ROOM.toLowerCase() && r.id.toLowerCase() === s.DOOR.id);
  const at = refs.map((r) => r.pos.slice(0, 3).map(Math.round).join()); // the other one leads out of the shop
  assert.ok(at.includes([s.DOOR.x, s.DOOR.y, s.DOOR.z].join()), `the door is at ${at.join(' / ')}`);
  const from = (p: { x: number; y: number }) => Math.hypot(p.x - s.DOOR.x, p.y - s.DOOR.y);
  for (const p of s.SIDES) assert.ok(from(p) < 128, 'a spot beside the door is within the leaf'); // 128 u wide
  for (const p of Object.values(s.FAR)) assert.ok(from(p) > 128 + 29, 'a spot away from it is not'); // and half a body
});
