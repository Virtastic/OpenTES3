// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2019 (findings 1156, 1157: a page reloaded right after a quest line): the two lines it runs are Caius's own result in
// Morrowind.esm, and the hooks it sends are parsed. Skips without wasm-build/ or the master.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';

const FILE = join(SCEN_DIR, 's2019-page-closed-right-after-the-orders.mjs');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua');
const skip = existsSync(FILE) && existsSync(LUA) ? false : 'wasm-build/ or openmw/ is not part of the server image';

test("s2019: the lines it runs are the result of Caius's first orders", { skip: skip || (MW ? false : 'no retail Morrowind.esm') }, async () => {
  const s = await import(FILE) as { INFO: string; LINES: string[] };
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    if (r.type !== 'INFO' || zstr(sub(r, 'INAM')) !== s.INFO) continue;
    const result = zstr(sub(r, 'BNAM')).split(/\r?\n/).map((l) => l.replace(/;.*$/, '').trim().toLowerCase());
    for (const l of s.LINES) assert.ok(result.includes(l.toLowerCase()), `Caius's result has no line "${l}": ${result.join(' | ')}`);
    return;
  }
  assert.fail(`no INFO ${s.INFO}`);
});

test('s2019: the hooks it sends are parsed', { skip }, () => {
  const lua = readFileSync(LUA, 'utf8');
  for (const h of ["'^mwscript:", "'^gscript:"]) assert.ok(lua.includes(h), `player.lua parses no ${h}`);
});
