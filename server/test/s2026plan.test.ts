// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2220 (finding 924): s2026's reading of a cold return, and its verdict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const NAME = 's2026-returning-start-cold.mjs';
const LUA = join(process.cwd(), '..', 'openmw', 'files', 'data', 'scripts', 'mp', 'bootroom.lua');
const skip = existsSync(DIR) && existsSync(LUA) ? false : 'wasm-build/ or openmw/ is not in this build context';

test('s2026: the room must save two thirds of the standing still, and stay between the page and the engine', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => f.startsWith('s2026-')), [NAME]);
  const m = await import(pathToFileURL(join(DIR, NAME)).href);
  assert.ok(readFileSync(LUA, 'utf8').includes(`M.KEY = '${m.ROOM}'`));
  const rows = [[10, 300, 'https://h/mwdata/Morrowind.bsa?v=1', 0, 9, 0], [20, 250.4, 'https://h/mods/openmw-web-assets.bsa', 0, 9, 1], [30, 900, 'https://h/mwdata/Morrowind.esm', 0, 9, 0], [99, 700, 'https://h/mwdata/Morrowind.bsa', 0, 9, 0]];
  assert.deepEqual(m.archiveReads(rows, 50), { n: 2, ms: 550 });
  const log = [{ event: 'player.cell_change', id: 7, cellKey: '-2,-9' }, { event: 'player.cell_change', id: 8, cellKey: '0,0' }].map((e, i) => (i ? 'mp  | ' : '') + JSON.stringify(e));
  assert.deepEqual(m.cellsOf([...log, 'not json'], 7), ['-2,-9']);
  assert.deepEqual(m.cellsOf(log, 8), ['0,0'], 'a line with a prefix');
  const room = { pass: 'room', away: 10, cells: ['-2,-9'], waited: true, reads: { n: 4, ms: 1500 } }, def = { pass: 'default', away: 12, cells: ['-2,-9'], waited: false, reads: { n: 80, ms: 40_000 } };
  assert.equal(m.verdict(room, def), null);
  assert.match(m.verdict({ ...room, away: 9000 }, def), /9000 units from the saved spot/);
  assert.match(m.verdict({ ...room, cells: [m.ROOM, '-2,-9'] }, def), /told of the boot room/);
  assert.match(m.verdict(room, { ...def, cells: ['0,0'] }), /first cell the server heard of was 0,0/);
  assert.match(m.verdict({ ...room, cells: [] }, def), /no cell for this session/);
  assert.match(m.verdict({ ...room, waited: false }, def), /never waited/);
  assert.match(m.verdict(room, { ...def, reads: { n: 2, ms: 500 } }), /not cold/);
  assert.match(m.verdict({ ...room, reads: { n: 50, ms: 20_000 } }, def), /stood still 20000 ms/);
});
