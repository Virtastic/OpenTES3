// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 128: the Holamayan cover opens at dawn and dusk by GameHour. It runs on the
// character's own client (own clock, OT3-1096), never on the sim peer's world clock.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
// @ts-expect-error plain ESM tool, no types
import { readRecords, zstr, sub, decode } from '../tools/esm-reader.mjs';
// @ts-expect-error plain ESM tool, no types
import { scriptTextHash } from '../tools/scan-quests.mjs';

const OVERRIDES = fileURLToPath(new URL('../tools/script-class-overrides.json', import.meta.url));
const MW = join(process.env.OMW_MWDATA ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url)), 'Morrowind.esm');
const ov = () => JSON.parse(readFileSync(OVERRIDES, 'utf8')) as { overrides: Record<string, { run: string; textHash?: string }> };

test('finding 128: HolamayanCover runs on the character\'s client', () => {
  assert.equal(ov().overrides['holamayancover']?.run, 'client');
});

test('...for the retail text it was written for', { skip: !existsSync(MW) && 'play/mwdata/Morrowind.esm absent' }, () => {
  let seen: string | undefined;
  for (const r of readRecords(MW) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
    if (r.type !== 'SCPT') continue;
    if ((zstr((sub(r, 'SCHD') as Buffer).subarray(0, 32)) as string).toLowerCase() === 'holamayancover') seen = scriptTextHash(decode(sub(r, 'SCTX') as Buffer)) as string;
  }
  assert.equal(seen, ov().overrides['holamayancover']?.textHash);
});
