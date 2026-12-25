// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2031 finding 696: ALMALEXIA'S SPEECH LEFT THE SECOND FRIEND WITHOUT CONTROLS. Sotha_Alma returns
// at TR_SothaSil >= 70, above its own EnablePlayerControls, and party credit hands 70 to a friend
// whose copy is still talking. The client gives the controls back when the journal passes the gate
// (scripts/mp/controlhold.lua; wasm-build/lua-tests/run.lua plays it). This reads the retail masters:
// the gates listed there are all there are, with the stage the script really asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { MW, factsOf } from './esmfacts';

const LUA = pathJoin(import.meta.dirname, '..', '..', 'openmw', 'files', 'data', 'scripts', 'mp', 'controlhold.lua');
const MASTERS = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
const skip = !existsSync(LUA) ? 'no client scripts here' : !MW || MASTERS.some((m) => !existsSync(pathJoin(MW!, m))) ? 'no retail data' : false;

// Three more return under a journal test and still give the controls back, each by itself:
// the play in Mournhold turns them on every frame its quest is not at 30, and the two werewolf changes
// send the player to Hircine there, whose own script (hircine1Script) gives them back after his speech.
const GIVEN_BACK: Record<string, string[]> = {
  playscript: ['if ( getjournalindex "ms_performers" == 30 )'],
  werechangescript: ['if ( getjournalindex bm_frostgiant2 == 100 )'],
  werechange2script: ['if ( getjournalindex bm_frostgiant2 == 100 )'],
};

/** The journal tests under which a script that takes the controls returns before a line that gives them back. A test
 *  for a stage BELOW some value is left out: a journal that moves on only leaves it. */
function journalGates(text: string): string[] {
  const lines = text.toLowerCase().split(/\r?\n/).map((l) => l.replace(/;.*/, '').trim());
  const last = lines.lastIndexOf('enableplayercontrols');
  if (!lines.some((l) => l === 'disableplayercontrols') || last < 0) return [];
  const out: string[] = [];
  const open: string[] = [];
  let given = false; // EnablePlayerControls already ran in this block
  lines.forEach((l, i) => {
    if (/^if\b/.test(l)) { open.push(l); given = false; }
    else if (/^else/.test(l)) { open[open.length - 1] = l; given = false; }
    else if (/^endif/.test(l)) { open.pop(); given = false; }
    else if (l === 'enableplayercontrols') given = true;
    else if (l === 'return' && i < last && !given && /getjournalindex [^<]*$/.test(open.at(-1) ?? '')) out.push(open.at(-1)!);
  });
  return out;
}

test('finding 696: the reader finds a journal gate above the line that gives the controls back, and nothing else', () => {
  assert.deepEqual(journalGates('if ( GetJournalIndex Q >= 70 )\nreturn\nendif\nDisablePlayerControls\nEnablePlayerControls\n'), ['if ( getjournalindex q >= 70 )']);
  assert.deepEqual(journalGates('if ( GetJournalIndex Q >= 70 )\nEnablePlayerControls\nreturn\nendif\nDisablePlayerControls\nEnablePlayerControls\n'), []);
  assert.deepEqual(journalGates('if ( GetJournalIndex Q < 15 )\nreturn\nendif\nDisablePlayerControls\nEnablePlayerControls\n'), []);
  assert.deepEqual(journalGates('if ( MenuMode == 1 )\nreturn\nendif\nDisablePlayerControls\nEnablePlayerControls\n'), []);
});

test('finding 696 on the retail masters: controlhold.lua lists every such script, at the stage it asks for', { skip }, async () => {
  const found: Record<string, string[]> = {};
  let takers = 0;
  for (const m of MASTERS) for (const [id, text] of (await factsOf(pathJoin(MW!, m))).scripts) {
    if (/^\s*disableplayercontrols/im.test(text)) takers++;
    const g = journalGates(text);
    if (g.length > 0) found[id] = g;
  }
  assert.ok(takers >= 10, `only ${takers} scripts take the controls: the masters were not read`);
  assert.deepEqual(found, { ...GIVEN_BACK, sotha_alma: ['if ( getjournalindex tr_sothasil >= 70 )'] });
  assert.match(readFileSync(LUA, 'utf8'), /^M\.GATES = \{ tr_sothasil = 70 \}$/m);
});
