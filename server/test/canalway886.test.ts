// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 886, second half: WHO HAD SOLVED THE PUZZLE CANAL FOUND ITS BRIDGES GONE. The script on the
// stairs begins by hiding both bridges; the drowning shows them and takes the glow and the force field away for
// good. On a new page it begins again before the server has said anything, and that first Disable was taken as
// the character's own fact: the finished script never shows them a second time. Judged by the character's facts
// alone, so it holds with [sharing] scriptClasses on and off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupWorld, contentRef, eventsOf, settle, GROUP_CELL } from './partygroup';
import { TestClient } from './helpers';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));
const SCANNER = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'scan-quests.mjs');
const A = 21, B = 22, GLOW = 23, FIELD = 24, STAIRS = 25;
const refs = { [GROUP_CELL]: { 'c:21:0': { id: 'bridge a', ops: ['disable', 'enable'] }, 'c:22:0': { id: 'bridge b', ops: ['disable', 'enable'] },
  'c:23:0': { id: 'glow', ops: ['disable'] }, 'c:24:0': { id: 'field', ops: ['disable'] }, 'c:25:0': { id: 'stairs', ops: ['disable'] } } };
const classes = { canal: { run: 'client', why: ['reads-player'], attachedTo: ['stairs'],
  analysis: { readsPlayer: ['own-way', 'player-ref'], globalsRead: [], globalsWritten: [], refWrites: ['disable', 'enable'], onActivate: false, onDeath: false,
    wayOpened: { shown: ['bridge a', 'bridge b'], gone: ['field', 'glow'] } } } };
type Cell = { cellKey: string; disabled: string[] };

for (const on of [true, false]) test(`finding 886: a way opened once stays open on a new page (script classes ${on ? 'on' : 'off'})`, async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: on } }, refs, { 'script-classes.json': classes, 'client-local-refs.json': { [GROUP_CELL]: { 'c:25:0': 'canal' } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) f.c.sendEvent('ChargenComplete', {});
  const toggle = (c: TestClient, index: number, enabled: boolean) => c.sendEvent('ObjectEnabled', { ref: contentRef(index), cellKey: GROUP_CELL, enabled, script: 'canal' });
  const begin = async (c: TestClient) => { toggle(c, A, false); toggle(c, B, false); await settle(); };
  const drown = async (c: TestClient) => { toggle(c, A, true); toggle(c, B, true); toggle(c, GLOW, false); toggle(c, FIELD, false); toggle(c, STAIRS, false); await settle(); };
  const enter = async (c: TestClient): Promise<string[]> => {
    c.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0);
    await settle();
    c.inbox.events.length = 0;
    c.sendCellChange(GROUP_CELL, 4096, 4096, 0);
    return [...((await c.waitEvent('WorldCellState', (v) => (v as Cell).cellKey === GROUP_CELL)).value as Cell).disabled].sort();
  };
  const bridges = ['c:21:1', 'c:22:1'], done = ['c:23:1', 'c:24:1', 'c:25:1'];

  // Nobody has drowned: the bridges are hidden, as the script has it, however often the page is new.
  await begin(a.c); await begin(b.c);
  assert.deepEqual(await enter(a.c), bridges);
  await drown(a.c);
  assert.deepEqual(await enter(a.c), done, 'open for Avis');

  // A new page: the script begins again.
  a.c.close();
  await settle();
  const again = await TestClient.connect(w.server.port);
  t.after(() => again.close());
  await again.joinExisting('Avis');
  assert.deepEqual(await enter(again), done);
  again.inbox.events.length = 0;
  await begin(again);
  const told = eventsOf(again, 'ObjectEnabled').filter((e) => e.enabled === true).map((e) => (e.ref as { __refnum: { index: number } }).__refnum.index).sort();
  assert.deepEqual(told, [A, B], 'the page is told to show the bridges it has just hidden');
  assert.deepEqual(await enter(again), done, 'and they stand at the next visit');

  // A character who logged in on an older server carries the wrong fact already.
  const charId = a.charId;
  for (const r of bridges) assert.equal(w.server.world.writeFact!(charId, GROUP_CELL, r, { t: 'disabled' }), true);
  assert.deepEqual(await enter(again), done, 'put right when the room is next told to them');
  assert.deepEqual(await enter(again), done);

  // Brannoc has not drowned: the room is closed, in a party with Avis too, and Avis's stays open beside a friend who begins.
  assert.deepEqual(await enter(b.c), bridges);
  const me = w.server.roster.inWorld().find((p) => p.name === 'Avis')!;
  w.party({ ...a, c: again, me }, b);
  await settle(400);
  await begin(b.c);
  assert.deepEqual(await enter(again), done);
});

test('finding 886: the scanner tells what an opened way shows and what it takes away', async () => {
  const { wayOpened } = await import(SCANNER) as unknown as { wayOpened: (text: string) => { shown: string[]; gone: string[] } | null };
  const S = (body: string) => wayOpened(`begin x\nshort state\n${body}\nend`);
  assert.deepEqual(S('if ( state == 0 )\n"Bridge"->disable\nset state to 1\nelse\n"bridge"->enable\n"Field"->Disable ; gone\ndisable\nendif'), { shown: ['bridge'], gone: ['field'] });
  assert.equal(S('if ( state == 0 )\n"bridge"->disable\nset state to 1\nelse\n"bridge"->enable\ndisable\nendif'), null, 'nothing would tell');
  assert.equal(S('if ( state == 0 )\n"bridge"->disable\nelse\n"bridge"->enable\n"field"->disable\nendif'), null, 'it may close again');
});

test('finding 886 on the retail masters: the Puzzle Canal alone', MW ? {} : { skip: 'no retail data' }, async () => {
  const { wayOpened, load } = await import(SCANNER) as unknown as {
    wayOpened: (text: string) => { shown: string[]; gone: string[] } | null; load: (files: string[]) => { scripts: Map<string, string> } };
  const db = load(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f)));
  assert.deepEqual([...db.scripts].filter(([, text]) => wayOpened(text)).map(([id]) => id), ['puzzlecanal']);
  assert.deepEqual(wayOpened(db.scripts.get('puzzlecanal')!), { shown: ['puzzle canal bridge a', 'puzzle canal bridge b'], gone: ['puzzle canal force field', 'puzzle canal glow'] });
});
