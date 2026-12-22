// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 526: THE GHOSTGATE'S TWO GATES RISE FOR EVERYBODY. Their switches keep "moving" in a global of
// their own, so the scanner took the scripts for a character's story and the presser's engine alone ran them: the
// gate stayed down on a friend's screen and for the sim peer, so a companion never got through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentTable } from '../src/core/content-table';
import { tmpDir } from './tmpdirs';

const MW = process.env.OMW_MWDATA ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));
const TOOL = fileURLToPath(new URL('../tools/scan-quests.mjs', import.meta.url));

test('finding 526: the retail switches run on the sim peer, and a press is told to it', { skip: existsSync(join(MW, 'Tribunal.esm')) ? false : 'retail data absent' }, () => {
  const out = tmpDir('ghostgates-');
  execFileSync(process.execPath, [TOOL, '--out-dir', out, '--data-dir', MW], { stdio: 'ignore' });
  const scripts = JSON.parse(readFileSync(join(out, 'script-classes.json'), 'utf8')) as Record<string, { run: string; why: string[] }>;
  const table = ContentTable.defaults();
  table.setScriptClasses(scripts as never);
  for (const id of ['gg_opengate1', 'gg_opengate2']) {
    assert.equal(scripts[id]!.run, 'world', id);
    assert.equal(scripts[id]!.why.includes('override-text-changed'), false, id);
    assert.equal(table.scriptClasses?.worldOnActivate?.includes(id), true, id);
  }
  // Nobody else reads the two globals: no quest and no line waits for them.
  const users = Object.entries(scripts as unknown as Record<string, { analysis?: { globalsRead: string[]; globalsWritten: string[] } }>)
    .filter(([, e]) => [...(e.analysis?.globalsRead ?? []), ...(e.analysis?.globalsWritten ?? [])].some((g) => /^gg_gate/.test(g))).map(([id]) => id).sort();
  assert.deepEqual(users, ['gg_opengate1', 'gg_opengate2']);
});
