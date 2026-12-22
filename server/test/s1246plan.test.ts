// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1246 trades a stolen item. A player struck within the last 10 s cannot trade (trade.ts self_combat), and
// Arrille's customers strike a thief at once, so the theft must be made where nobody is. The room's facts come
// from Morrowind.esm. Skips when the wasm-build tree or the retail data are absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's1246-stolen-goods-trade-relog-restart.mjs');
const skip = !existsSync(FILE) ? 'wasm-build/ is not in this build context' : !MW ? 'no retail Morrowind.esm' : false;

test('s1246: the theft is made in a room with no NPC in it, with something to take, two steps from the guards', { skip }, async () => {
  const src = readFileSync(FILE, 'utf8');
  const room = /const ROOM = "([^"]+)"/.exec(src)?.[1];
  assert.ok(room, 'ROOM');
  const f = await morrowind();
  const inside = f.refs.filter((r) => r.cell === room);
  assert.ok(inside.length > 0, `${room} is not a cell of Morrowind.esm`);
  assert.deepEqual(inside.filter((r) => f.npcs.has(r.id)).map((r) => r.id), [], 'a witness stands in the room');
  assert.ok(inside.some((r) => r.id === 'misc_com_redware_flask'), 'nothing to take');
  assert.ok(f.refs.some((r) => r.cell === '-2,-9' && r.id === 'imperial guard'), 'no guard outside to arrest B');
  assert.doesNotMatch(src, /puppetedActors/, 'an empty room has no actor to wait for');
});
