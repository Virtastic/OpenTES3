// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2542: WHAT IS ONLY HEARD. A page that has just loaded holds 0 in every local. Finding 1390 names the scripts that do a lasting
// thing again from there; one that only rings a bell, says a line or shows a message once was not named, and did it on every page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { TestClient } from './helpers';
import { GROUP_CELL, groupWorld, settle } from './partygroup';
import { MW, ROOT } from './esmfacts';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const heard = (body: string): unknown => (sq.actsFromZero as (text: string, heard?: boolean) => { locals: string[] } | null)(`begin x\nshort doOnce\n${body}\nend`, true)?.locals ?? null;
test('finding 2542: the scanner knows a script that is heard again when it has forgotten that it was', () => {
  assert.deepEqual(heard('if ( GetJournalIndex q == 100 )\nif ( doOnce == 0 )\nPlaySound bell\nset doOnce to 1\nendif\nendif'), ['doonce']);
  assert.deepEqual(heard('if ( doOnce == 0 )\nif ( GetDistance Player < 500 )\nSay "a.wav" "Hello"\nset doOnce to 1\nendif\nendif'), ['doonce']);
  assert.deepEqual(heard('if ( doOnce == 0 )\nif ( GetDistance Player < 500 )\nMessageBox "It is cold."\nset doOnce to 1\nendif\nendif'), ['doonce']);
  assert.equal(heard('if ( GetSoundPlaying wind == 0 )\nPlayLoopSound3D wind\nendif'), null, 'a loop');
  assert.equal(heard('PlaySound bell\nset doOnce to 1'), null, 'heard whatever it remembers');
  assert.equal(heard('if ( doOnce == 0 )\nif ( OnActivate == 1 )\nPlaySound bell\nset doOnce to 1\nendif\nendif'), null, 'it waits for the click');
});

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
test('finding 2542 on the retail masters: the six stones; nothing marked before is marked otherwise', { skip }, async () => {
  const { ContentTable, ownLocalScriptIds } = await import('../src/core/content-table');
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  type Rows = Record<string, { run: string; attachedTo?: string[]; analysis: Record<string, unknown> }>;
  const s = (sq.scan as (f: string[]) => { scriptClasses: Rows; clientLocals: Record<string, Record<string, string>> })(defaultContentList(MW!));
  const marked = Object.entries(s.scriptClasses).filter(([, c]) => c.run === 'client' && c.attachedTo?.length && c.analysis.heardFromZero).map(([id]) => id).sort();
  console.log(`# ${marked.length} heard again: ${marked.join(' ')}`);
  for (let i = 1; i <= 6; i++) assert.ok(marked.includes(`stoneeffect${i}script`), `stone ${i}`);
  for (const id of marked) assert.equal(s.scriptClasses[id]!.analysis.actsFromZero, undefined, id);
  const table = ContentTable.defaults();
  table.setClientLocalRefs(s.clientLocals);
  table.setScriptClasses(s.scriptClasses as never);
  // The first stone's script is on a second object as well (act_bm_sun_parts), so all are asked by the object, not by the script's one place.
  const at = Object.values(s.clientLocals).flatMap((refs) => Object.entries(refs)).filter(([, id]) => /^stoneeffect[1-6]script$/i.test(id));
  assert.equal(new Set(at.map(([, id]) => id.toLowerCase())).size, 6, 'every stone stands somewhere');
  for (const [refKey, id] of at) assert.deepEqual([...(table.memberRestoreOf(refKey) ?? [])], ['doonce'], id);
  assert.ok(!ownLocalScriptIds(table.scriptClasses, table.scriptsToKeep()).includes('stoneeffect1script'), 'none of those kept with script classes off');
});

test('finding 2542 on the server: what such a script remembers goes out with the login', async (t) => {
  const STONES = '9,9', analysis = { readsPlayer: ['journal'], globalsRead: [], globalsWritten: [], refWrites: [], onActivate: false, onDeath: false };
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } }, {
    'script-classes.json': { stonescript: { run: 'client', why: ['reads-player'], attachedTo: ['stone'], analysis: { ...analysis, heardFromZero: ['doonce'] } }, plainscript: { run: 'client', why: ['reads-player'], attachedTo: ['plain'], analysis } },
    'client-local-refs.json': { [STONES]: { 'c:23:0': 'stonescript', 'c:24:0': 'plainscript' } } });
  const a = await w.join('Avis');
  w.server.playerStore.update(a.charId, (d) => { d.memberVars = { [STONES]: { 'c:23:1': { doOnce: 1 }, 'c:24:1': { doOnce: 1 } } }; });
  a.c.close();
  await settle();
  const again = await TestClient.connect(w.server.port);
  t.after(() => again.close());
  await again.joinExisting('Avis');
  const view = (await again.waitEvent('PhaseView', (v) => (v as { full?: boolean }).full === true, 5000)).value as { members?: object };
  assert.deepEqual(view.members, { [STONES]: { 'c:23:1': { doOnce: 1 } } });
});
