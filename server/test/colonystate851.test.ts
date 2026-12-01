// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-851: Bloodmoon's ColonyState (the Raven Rock colony's stage, raised by the East Empire
// Company contracts) must be a STORY global: the character's own, never relayed to another player
// and never the sim peer's seed (core/quests.ts). ContentTable.setScriptClasses keeps a global out
// of storyGlobals as soon as any world- or both-class script writes it, so this pins the retail
// classification: every script that writes ColonyState is client class. s987 plays the first
// contract for two players on top of it. Skipped without the retail ESMs.
import { tmpDataDir } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentTable } from '../src/core/content-table';

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && existsSync(join(d, 'Morrowind.esm')) && existsSync(join(d, 'Bloodmoon.esm')));

type Row = { run?: string; analysis?: { globalsRead?: string[]; globalsWritten?: string[] } };

test('retail scan: every writer of ColonyState is client class, so the content table keeps it a story global', { skip: mw ? false : 'no retail Morrowind.esm + Bloodmoon.esm under play/mwdata' }, async () => {
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (files: string[]) => { scriptClasses: Record<string, Row> } };
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(mw!, f)).filter((f) => existsSync(f));
  const classes = scan(files).scriptClasses;
  const has = (list: string[] | undefined) => (list ?? []).some((g) => g.toLowerCase() === 'colonystate');
  const writers = Object.entries(classes).filter(([, r]) => has(r.analysis?.globalsWritten));
  assert.ok(writers.some(([id]) => id === 'colonytimer'), `ColonyTimer (started by CO_1's hand-in) is not listed as a writer: ${writers.map(([id]) => id).join(', ')}`);
  const shared = writers.filter(([, r]) => r.run !== 'client');
  assert.deepEqual(shared.map(([id, r]) => `${id}:${r.run}`), [], 'a world/both-class script writes ColonyState: the content table would make it a shared global');
  const ct = await ContentTable.load(tmpDataDir());
  ct.setScriptClasses(classes as never);
  assert.equal(ct.storyGlobals?.has('colonystate'), true, 'ColonyState is not in the content table\'s story globals');
});
