// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1448: a thing that explodes a spell on its own spot is there to be seen. ExplodeSpell from an object that is no
// actor is told to nobody (miscextensions.cpp OpExplodeSpell), so its script has to run where there is a screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
// @ts-expect-error plain ESM tool, no types
import { load, scriptTextHash } from '../tools/scan-quests.mjs';

const MW = process.env.OMW_MWDATA ?? new URL('../../play/mwdata', import.meta.url).pathname;
const FILES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => `${MW}/${f}`);
const RINGS = ['glenmorilring', 'hroldarring', 'ulfgarring', 'wolfritualring'];
const overrides = JSON.parse(readFileSync(new URL('../tools/script-class-overrides.json', import.meta.url), 'utf8')).overrides as Record<string, { run: string; textHash?: string }>;

test('1448: the four ritual rings run on every engine', () => {
  for (const id of RINGS) assert.equal(overrides[id]?.run, 'both', id);
});

test('1448 on retail: they are all the things that explode a spell by themselves, and the texts are the ones judged', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  const db = load(FILES) as { scripts: Map<string, string> };
  const own = [...db.scripts].filter(([, text]) => /^\s*explodespell\b/im.test(text)).map(([id]) => id).sort();
  assert.deepEqual(own, [...RINGS, 'trapprojscript'].sort()); // the trap reads the player: it runs on the page already
  for (const id of RINGS) assert.equal(scriptTextHash(db.scripts.get(id)), overrides[id]!.textHash, id);
});
