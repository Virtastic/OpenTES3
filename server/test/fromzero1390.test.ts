// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1390: WHAT A SCRIPT DID AGAIN AT EVERY LOGIN. A page that has just loaded holds 0 in every local of every
// object. The character's own values came with the state of the cell, a moment after the player, and until then the
// scripts there ran from the start: Maryn's chest got five more raw ebony, the Puzzle Canal took its bridges away, an NPC
// spoke to the player again. The scanner names such scripts now, and what they remember goes out at login.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { groupWorld, settle, GROUP_CELL } from './partygroup';
import { TestClient } from './helpers';
import { MW, ROOT } from './esmfacts';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const actsFromZero = sq.actsFromZero as (text: string) => { locals: string[]; gives: string[] } | null;
const S = (body: string, vars = 'short doOnce'): unknown => actsFromZero(`begin x\n${vars}\n${body}\nend`);

test('finding 1390: the scanner knows a script that does a lasting thing again when it has forgotten that it did', () => {
  const once = { locals: ['doonce'], gives: [] };
  assert.deepEqual(S('if ( doOnce == 0 )\nif ( GetDistance Player < 500 )\nForceGreeting\nset doOnce to 1\nendif\nendif'), once);
  assert.deepEqual(S('if ( doOnce == 1 )\nreturn\nendif\nEnable\nset doOnce to 1'), once, 'also behind a return');
  assert.deepEqual(S('if ( doOnce == 0 )\n"a chest"->AddItem "gold_001" 5\nset doOnce to 1\nendif'), { ...once, gives: ['gold_001'] });
  assert.deepEqual(S('if ( state == 0 )\n"bridge a"->disable\nset state to 10\nelseif ( state == 10 )\n"bridge a"->enable\nset state to 100\nendif', 'float timer\nshort state'),
    { locals: ['state', 'timer'], gives: [] }, 'the whole memory, not half of it');
  assert.equal(S('if ( doOnce == 0 )\nif ( OnActivate == 1 )\nForceGreeting\nset doOnce to 1\nendif\nendif'), null, 'it waits for the player\'s click');
  assert.equal(S('if ( doOnce == 0 )\nPlaySound "bell"\nset doOnce to 1\nendif'), null, 'a sound');
  assert.equal(S('if ( doOnce == 0 )\nset doOnce to 1\nendif\nif ( GetJournalIndex q >= 10 )\nEnable\nendif'), null, 'done again by its own test, whatever it remembers');
  assert.equal(S('if ( state == 1 )\nForceGreeting\nset state to 2\nendif', 'short state'), null, 'an empty memory does nothing');
  assert.equal(S('if ( GetJournalIndex q < 10 )\nif ( doOnce == 0 )\nif ( GetJournalIndex q > 20 )\nEnable\nset doOnce to 1\nendif\nendif\nendif'), null, 'never reached');
});

const CHEST = 'raven rock, uryn maren\'s house', KEY = 'c:20:1'; // the tables name Morrowind.esm 0, the session's list 1
const analysis = { readsPlayer: ['journal'], globalsRead: [], globalsWritten: [], refWrites: [], onActivate: false, onDeath: false };
const rows = (chest: Record<string, unknown>): Record<string, unknown> => ({
  'script-classes.json': { chestscript: { run: 'client', why: ['reads-player'], attachedTo: ['chest'], analysis: { ...analysis, ...chest } },
    bellscript: { run: 'client', why: ['reads-player'], attachedTo: ['bell'], analysis } },
  'client-local-refs.json': { [CHEST]: { 'c:20:0': 'chestscript', 'c:21:0': 'bellscript' } },
});
type View = { full?: boolean; members?: Record<string, Record<string, Record<string, number>>> };

for (const scriptClasses of [true, false]) {
  test(`finding 1390: such a script's memory is on the page before the player reaches the room, script classes ${scriptClasses ? 'on' : 'off'}`, async (t) => {
    const w = await groupWorld(t, { sharing: { scriptClasses } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } }, rows({ actsFromZero: ['doonce', 'enabled'] }));
    const a = await w.join('Avis');
    w.server.playerStore.update(a.charId, (d) => { d.memberVars = { [CHEST]: { [KEY]: { doOnce: 2, enabled: 1 }, 'c:21:1': { doOnce: 1 } } }; });
    a.c.close();
    await settle();
    const again = await TestClient.connect(w.server.port);
    t.after(() => again.close());
    await again.joinExisting('Avis');
    const view = (await again.waitEvent('PhaseView', (v) => (v as View).full === true, 5000)).value as View;
    assert.deepEqual(view.members, { [CHEST]: { [KEY]: { doOnce: 2, enabled: 1 } } }, 'the chest knows it is filled; the bell may wait for its room');
  });
}

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
test('finding 1390 on the retail masters', { skip }, async () => {
  const { ContentTable } = await import('../src/core/content-table');
  type Scan = { scriptClasses: Record<string, { run: string; attachedTo?: string[]; analysis: Record<string, unknown> }>; clientLocals: Record<string, Record<string, string>> };
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const scanned = (sq.scan as (f: string[]) => Scan)(defaultContentList(MW!));
  const c = scanned.scriptClasses;
  for (const id of ['puzzlecanal', 'colonychestmaryn', 'manisvirmscript', 'werestatue1script', 'werestatue2script', 'beastbearscript']) {
    assert.ok(Array.isArray(c[id]?.analysis.actsFromZero), `${id} must not start from zero`);
  }
  const table = ContentTable.defaults();
  table.setClientLocalRefs(scanned.clientLocals);
  table.setScriptClasses(c as never);
  const canal = Object.entries(scanned.clientLocals['vivec, puzzle canal, center'] ?? {}).find(([, id]) => id === 'puzzlecanal')![0];
  assert.deepEqual([...(table.memberRestoreOf(canal) ?? [])].sort(), ['state', 'timer']);
});
