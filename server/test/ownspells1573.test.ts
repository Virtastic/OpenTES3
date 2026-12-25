// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1573: a diseased creature gives itself its disease by its script. With script classes on that ran on the simulator only,
// and the page, which rolls the infection when somebody opens the body (actionopen.cpp), had a healthy one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain ESM tool, no types
import { givesOwnSpells, load, scan } from '../tools/scan-quests.mjs';

const MW = process.env.OMW_MWDATA ?? new URL('../../play/mwdata', import.meta.url).pathname;
const FILES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW, f));

test('1573: a script that only gives its own creature a spell, and nothing that does more', () => {
  const script = (...body: string[]): string => ['Begin x', 'DontSaveObject', 'if ( CellChanged == 0 )', 'return', 'endif', ...body, 'End'].join('\r\n');
  assert.equal(givesOwnSpells(script('if ( GetBlightDisease == 0 )', 'AddSpell "a sickness" ; its own', 'endif')), true);
  assert.equal(givesOwnSpells(script()), false);
  for (const more of ['player->AddSpell "a sickness"', 'SetFight 90', 'set state to 1', 'if ( OnDeath == 1 )', 'RemoveSpell "a sickness"', 'Journal q 10']) {
    assert.equal(givesOwnSpells(script('AddSpell "a sickness"', more)), false, more);
  }
});

test('1573 on retail: every script that only makes its creature sick runs on the page as well', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  const db = load(FILES) as { scripts: Map<string, string>; actorAttached: Set<string> };
  const classes = (scan(FILES) as { scriptClasses: Record<string, { run: string; why: string[]; attachedTo?: string[] }> }).scriptClasses;
  const own = Object.entries(classes).filter(([, c]) => c.why.includes('own-spells'));
  assert.equal(own.length, 13, own.map(([id]) => id).join(','));
  for (const [id, c] of own) assert.ok(c.run === 'both' && /^disease/.test(id) && (c.attachedTo ?? []).length > 0, id);
  // Whoever else sickens its own creature is the page's script by class: nobody is left out.
  for (const [id, text] of db.scripts) if (/^disease/.test(id) && db.actorAttached.has(id)) assert.notEqual(classes[id]?.run, 'world', id);
});
