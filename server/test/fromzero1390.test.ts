// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1390: WHAT A SCRIPT DID AGAIN AT EVERY LOGIN. A page that has just loaded holds 0 in every local of every
// object. The character's own values came with the state of the cell, a moment after the player, and until then the
// scripts there ran from the start: Maryn's chest got five more raw ebony, the Puzzle Canal took its bridges away, an NPC
// spoke to the player again. The scanner names such scripts now, and what they remember goes out at login.
// Finding 1391: with [sharing] scriptClasses off a page files only the scripts the server names (OwnScripts): those that
// hide their object once, hand something over, or hold a local that a stage hands on to a friend belong to them.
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
  assert.deepEqual(S('if ( doOnce == 0 )\nif ( GetJournalIndex q >= 10 )\nLock 100\nset doOnce to 1\nendif\nendif'), { ...once, locks: true }, 'finding 1411: a door it has locked once');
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

test('finding 1391: with script classes off the page is told to keep what such a script remembers', async (t) => {
  for (const [what, extra, named] of [['hides its object once', { hidesOnce: { doonce: 1 } }, ['chestscript']], ['hands something over', { givesAgain: ['gold_001'] }, ['chestscript']], ['locks its door once (1411)', { locksAgain: true }, ['chestscript']],
    ['neither', { actsFromZero: ['doonce'] }, undefined]] as const) {
    const w = await groupWorld(t, { sharing: { scriptClasses: false } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } }, rows(extra));
    const a = await w.join('Avis');
    const ids = (a.c.inbox.events.find((e) => e.name === 'OwnScripts')?.value as { ids?: object } | undefined)?.ids;
    assert.deepEqual(ids === undefined ? undefined : Object.values(ids), named, what);
  }
});

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
test('findings 1390 and 1391 on the retail masters', { skip }, async () => {
  const { ContentTable, ownLocalScriptIds } = await import('../src/core/content-table');
  const { buildEffectTables } = await import('../src/phase/effectcheck');
  type Scan = { scriptClasses: Record<string, { run: string; attachedTo?: string[]; analysis: Record<string, unknown> }>; clientLocals: Record<string, Record<string, string>>; quests: object };
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const scanned = (sq.scan as (f: string[]) => Scan)(defaultContentList(MW!));
  const c = scanned.scriptClasses;
  for (const id of ['puzzlecanal', 'colonychestmaryn', 'manisvirmscript', 'werestatue1script', 'werestatue2script', 'beastbearscript']) {
    assert.ok(Array.isArray(c[id]?.analysis.actsFromZero), `${id} must not start from zero`);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(c).filter(([, x]) => x.run === 'client' && x.attachedTo?.length && x.analysis.givesAgain).map(([id, x]) => [id, x.analysis.givesAgain])),
    { colonychestmaryn: ['ingred_raw_ebony_01'], glenmorilravencave: ['glenmoril_ring_bm'], ulfgarghostscript: ['ulfgar_ring'] });
  assert.deepEqual(Object.entries(c).filter(([, x]) => x.run === 'client' && x.attachedTo?.length && x.analysis.locksAgain).map(([id]) => id).sort(), ['colony_door_uryn']); // finding 1411
  const table = ContentTable.defaults();
  table.effectTables = buildEffectTables(scanned as never, scanned.quests as never);
  table.setClientLocalRefs(scanned.clientLocals);
  table.setScriptClasses(c as never);
  const named = ownLocalScriptIds(table.scriptClasses, table.scriptsToKeep());
  // 131: Hircine's opening speech; 787 and 1270: the bear's pack; 887: the statues of the maze; 1390: Maryn's chest; 1410: Azura, twice, and the riekling; 1411: Uryn's door; 1457: Taren Andoren; 1458: Hircine's question; 1459: the trackers; 2124: the Skaal stones, the horker, Malacath; 2126: the Ristaag; 2210: the wolf door.; 2761: the crank of Nchuleftingth's wall
  const days = new Set(table.dayKeeperScripts); // finding 1280
  assert.ok(named.includes('expelledmg'), 'the day keepers stay');
  assert.deepEqual(named.filter((id) => !days.has(id)).sort(), ['azuraend', 'beastbearscript', 'colony_door_uryn', 'colonychestmaryn', 'daedraboethiah2', 'daedramalacath', 'forcefieldscript', 'glenmorilravencave', 'hircine1script', 'hircine2script',
    'karrodguardscript', 'lorkhanheart', 'nchulfetingthright', 'powerboxscript', 'prisonerscript', 'puzzlecanal', 'redorancouncilor', 'rockslide', 'sotha_sothasil', 'spuriousscript',
    'stonebeastsscript', 'stoneearthscript', 'stonesunscript', 'stonetreesscript', 'stonewaterscript', 'stonewindscript', 'swimmerscript', 'tarenscript', 'therdonscript', 'trackerscript',
    'treesriekscript', 'tribend', 'ulfgarghostscript', 'weatherpowerscript', 'werestatue1script', 'werestatue2script', 'weretrackerscript', 'wolfdoorscript'], 'filed with script classes off');
  assert.ok(!named.includes('lookoutscript'), 'not every script');
  const canal = Object.entries(scanned.clientLocals['vivec, puzzle canal, center'] ?? {}).find(([, id]) => id === 'puzzlecanal')![0];
  assert.deepEqual([...(table.memberRestoreOf(canal) ?? [])].sort(), ['state', 'timer']);
  // Finding 1457: Taren Andoren hides with an empty memory and shows himself at MS_Adulterer 10 only; his walk is at 20.
  const taren = Object.values(scanned.clientLocals).flatMap((o) => Object.entries(o)).filter(([, id]) => id === 'tarenscript');
  assert.equal(taren.length, 1);
  for (const l of ['doonce', 'enabled', 'walkstate']) assert.ok(table.memberRestoreOf(taren[0]![0])?.has(l), l);
  // Findings 1458, 1459: each stands in one place, and its memory is on the page before its first frame could act.
  for (const [id, cell, locals] of [['hircine2script', "solstheim, mortrag glacier: huntsman's hall", ['speech', 'aspect']], ['weretrackerscript', '-22,23', ['doonce']], ['trackerscript', '-22,23', ['state', 'moving', 'sattirdone']]] as const) {
    const at = table.clientLocalPlace(id);
    assert.equal(at?.cellKey, cell, id);
    for (const l of locals) assert.ok(table.memberRestoreOf(at!.refKey)?.has(l), `${id} ${l}`);
  }
  assert.equal(table.clientLocalPlace('weretrackerstatscript'), undefined, 'three trackers: no one place');
});
