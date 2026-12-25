// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1701 (finding 251): a character's kill tally is one-shot progress and flushes 'soon' (OT3-278),
// not on the 10 s 'debounced' timer: the death is the sim peer's report, so no client oseq write
// carries the killer's doc, and a world crash in that window lost a "kill N of X" count.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';

const src = readFileSync(join(import.meta.dirname, '..', 'src', 'server.ts'), 'utf8');
const bump = src.slice(src.indexOf('world.setCharacterKills({'), src.indexOf('world.setEconomyRules('));

test('the kill tally bump flushes soon, never debounced', () => {
  srcMatch(bump, /doc\.kills\[refId\] = n; \}, 'soon'\)/);
  srcNoMatch(bump, /\}, 'debounced'\)/);
});
