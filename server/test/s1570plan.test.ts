// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1611 (proof 16cdd7c5, s1570 both tries): the walker stood at Castle Ebonheart's gate,
// 1305 u short, with no cliff-guard line in the peer's log. The gate is a LOAD door
// (ex_imp_loaddoor_03 at x 10151 in a door frame at the end of the causeway bridge) and the plateau
// behind it is walled: AiTravel cannot reach it in any game. Every leg must stay on the causeway,
// east of the gate, on the road the walkers of that run followed (y -100700..-100600, z 1332).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FILE = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', 's1570-travel-along-ebonheart-brink.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

test('s1570: every destination is on the causeway east of the castle gate, never behind it', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href);
  const gate = 10151;
  for (const [name, p] of [['START', m.START], ...m.LEGS.map((l: { name: string; to: unknown }) => [l.name, l.to])] as [string, { x: number; y: number; z: number }][]) {
    assert.ok(p.x > gate + 200, `${name} (${p.x},${p.y}) is at or behind the gate (a load door AiTravel never crosses)`);
    assert.ok(p.y >= -100700 && p.y <= -100600, `${name} y ${p.y} is off the causeway`);
    assert.ok(p.z > m.FLOOR_Z, `${name} z ${p.z} is below the fall floor`);
  }
});
