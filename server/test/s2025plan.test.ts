// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1124: s2025's verdict: no sound read stops the game, and the control pass (?voicewait=0) does block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const NAME = 's2025-voice-and-music-no-freeze.mjs';
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';

test('s2025: a waiting line passes, a blocking one or a control that never blocks does not', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => f.startsWith('s2025-')), [NAME]);
  const m = await import(pathToFileURL(join(DIR, NAME)).href);
  const rows = [[1, 640.2, 'https://h/mwdata/Sound/Vo/d/m/Atk_DM001.mp3?v=2', 0, 21000, 0], [2, 700, 'https://h/mwdata/Morrowind.bsa', 0, 9, 0]];
  assert.deepEqual(m.soundReads(rows), [{ file: 'Atk_DM001.mp3', ms: 640 }]);
  const ok = { pass: 'wait', reads: [], soon: 3, lost: 0, worstFrame: 60 };
  assert.equal(m.verdict(ok, 700), null);
  assert.match(m.verdict({ ...ok, reads: m.soundReads(rows) }, 700), /stood still for Atk_DM001\.mp3 640 ms/);
  assert.match(m.verdict({ ...ok, soon: 2 }, 700), /only 2 of 3/);
  assert.match(m.verdict({ ...ok, lost: 1 }, 700), /could not be fetched/);
  assert.match(m.verdict({ ...ok, worstFrame: 900 }, 700), /a frame of 900 ms/);
  assert.equal(m.verdict({ ...ok, pass: 'block', reads: m.soundReads(rows) }, 700), null);
  assert.match(m.verdict({ ...ok, pass: 'block' }, 700), /never blocked/);
});
