// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2018 (finding 598: what is done while the link is dead stays done): its verdict takes the good record and names
// each loss, and the hooks it sends are parsed. Skips without wasm-build/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's2018-dead-link-keeps-the-last-seconds.mjs');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua');
const skip = existsSync(FILE) && existsSync(LUA) ? false : 'wasm-build/ or openmw/ is not part of the server image';

test('s2018: all four kept passes, each one lost is named', { skip }, async () => {
  const s = await import(FILE);
  const none = { type: 3 };
  const good = () => ({ worn: [s.NEW], actives: [s.POTION], keys: [none, { type: 0, id: s.NEW }, none], notes: [{ note: s.NOTE }] });
  assert.equal(s.lost(good()), null);
  assert.equal(s.lost({ ...good(), actives: null }), null, 'a potion past its time is not asked for');
  assert.match(s.lost({ ...good(), worn: [s.OLD] }), /not in hand/);
  assert.match(s.lost({ ...good(), worn: [s.OLD, s.NEW] }), /back in hand/);
  assert.match(s.lost({ ...good(), actives: [] }), /potion stopped/);
  assert.match(s.lost({ ...good(), keys: [none, none, none] }), /key 2/);
  assert.match(s.lost({ ...good(), notes: {} }), /map note/);
});

test('s2018: the hooks it sends are parsed', { skip }, () => {
  const lua = readFileSync(LUA, 'utf8');
  for (const h of ["'^use:", "'^give:", "'^quickkey:", "'^mapnote:", "'uiprobe'", "'actives'", "'netdrop'"]) assert.ok(lua.includes(h), `player.lua parses no ${h}`);
});
