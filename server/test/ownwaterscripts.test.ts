// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 700: WHAT WATCHES THE WATER WATCHES THE CHARACTER'S. A crank's water is the puller's own
// (DECISIONS-V2 OT3-943): their client runs the crank and moves its own water, and the sim peer's copy of the
// cell keeps the content's level for good. The objects that read that level still ran on the peer:
// raiseWaterToOpen, on the two trap doors of Old Mournhold: Forgotten Sewer, always answered "The crates on
// this trap door prevent you from opening it", the crates never floated off it, and the torches of Temple
// Sewers West burned under water. An object (not an actor) that reads GetWaterLevel and touches nothing else
// runs where the water is: on the character's client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
// @ts-expect-error plain ESM tool, no types
import { watchesWater } from '../tools/scan-quests.mjs';

const MW = process.env.OMW_MWDATA ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));
const TOOL = fileURLToPath(new URL('../tools/scan-quests.mjs', import.meta.url));
const skipRetail = existsSync(join(MW, 'Tribunal.esm')) ? false : 'retail data absent';

test('finding 700: a script that reads the water of its own cell', () => {
  assert.equal(watchesWater('Begin a\nif ( OnActivate )\n  set h to GetWaterLevel\nendif\nEnd'), true);
  assert.equal(watchesWater('Begin a\nif ( GetWaterLevel > myheight )\n  Enable\nendif\nEnd'), true);
  assert.equal(watchesWater('Begin a\n; GetWaterLevel is read elsewhere\nMessageBox "GetWaterLevel"\nEnd'), false, 'a comment or a text is no read');
  assert.equal(watchesWater('Begin a\nif ( GetWaterLevel < 0 )\n  "guard"->SetHealth 0\nendif\nEnd'), false, 'acts on another object: the shared one');
  assert.equal(watchesWater('Begin a\nif ( GetWaterLevel < 0 )\n  set "door".state to 1\nendif\nEnd'), false, 'writes another object');
});

test('finding 700 on retail: the sewer trap doors, their crates and the flooded torches run on the client', { skip: skipRetail }, () => {
  const out = tmpDir('own-water-');
  execFileSync('node', [TOOL, '--out-dir', out, ...['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW, f))], { stdio: 'ignore' });
  const c = JSON.parse(readFileSync(join(out, 'script-classes.json'), 'utf8')) as Record<string, { run: string; why: string[]; attachedTo: string[] }>;
  for (const id of ['raisewatertoopen', 'floatabovestartheight', 'waterstate_torchenable', 'waterstate_torchdisable']) {
    assert.deepEqual([c[id]?.run, c[id]?.why.includes('own-water')], ['client', true], id);
  }
  assert.deepEqual(c.raisewatertoopen!.attachedTo.sort(), ['ex_mh_swr_trapdr_blkd', 'in_m_sewer_trapdoor_01_blkd']);
  // An actor in the water is the shared one (DECISIONS-V2 OT3-943, "What stays shared"), and so is what is done to it.
  for (const id of ['drownonexit', 'drowned']) assert.equal(c[id]?.run, 'world', id);
});
