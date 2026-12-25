// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2651 (OT3-3583): SIGNED OUT AT NIGHT BESIDE ROLF, BACK BY DAY, AND THE RISTAAG WAS LOST. His script keeps "it was
// night"; by day that means a morning has come. A morning the player was there for ends the hunt, as in the original; one that came
// while they were signed out does not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { TestClient } from './helpers';
import { contentRef, groupWorld, settle, until, GROUP_CELL as HOME, type Body } from './partygroup';
import { frame, newWorld, parse } from './scriptplay';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const X = 'c:60:1';
/** The same bookkeeping as rolfScript's. */
const NIGHT = `short rolfstate
short rolftime
if ( rolftime == 0 )
if ( GameHour >= 21 )
set rolftime to 1
elseif ( GameHour <= 6 )
set rolftime to 1
endif
elseif ( rolftime == 1 )
if ( GameHour < 21 )
if ( GameHour > 6 )
set rolftime to 0
endif
endif
endif`;

// He walks: for half of the hunt he stands in the next cell, and the page names what it files by the cell he stands in.
for (const [CELL, x, where] of [[HOME, 4096, 'where the files put him'], ['1,0', 8300, 'in the next cell, where he has walked']] as const) test(`finding 2651: the night beside Rolf is neither given back at the login nor filed, ${where}`, async (t) => {
  const menu = (sq.menuLocals as (s: string) => Record<string, unknown>)(NIGHT);
  const w = await groupWorld(t, {}, { [HOME]: { 'c:60:0': { id: 'rolf' } } }, { 'menu-locals.json': { [HOME]: { 'c:60:0': menu } } });
  const a = await w.join('Avis');
  a.c.sendEvent('ChargenComplete', {});
  await settle();
  // What a record of the Christmas release holds.
  w.server.playerStore.update(a.charId, (d) => { d.memberVars = { [CELL]: { [X]: { rolftime: 1, rolfstate: 10 } } }; }, 'now');
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'signed out');
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting('Avis');
  c.sendCellChange(CELL, x, 4096, 0);
  const st = (await c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL, 6000)).value as { memberVars?: Record<string, Record<string, number>> };
  assert.deepEqual(st.memberVars?.[X], { rolfstate: 10 }, 'his state comes back, the night does not');
  c.sendEvent('MemberVarUpdate', { ref: contentRef(60), cellKey: CELL, name: 'rolfstate', value: 20 });
  c.sendEvent('MemberVarUpdate', { ref: contentRef(60), cellKey: CELL, name: 'rolftime', value: 0 });
  await until(() => w.server.playerStore.getCached(a.charId)?.memberVars?.[CELL]?.[X]?.['rolfstate'] === 20, 'his state is filed');
  await settle();
  assert.equal(w.server.playerStore.getCached(a.charId)?.memberVars?.[CELL]?.[X]?.['rolftime'], 1, 'nothing is filed for the night: the old row stands, and nobody is told it');
});

test('finding 2651, the game\'s own script: a morning in the game ends the hunt, one while signed out does not', { skip: MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files' }, async () => {
  const text = (sq.load as (f: string[]) => { scripts: Map<string, string> })(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f))).scripts.get('rolfscript')!;
  const rolf = parse('rolfscript', text), dropped = Object.keys((sq.menuLocals as (s: string) => Record<string, unknown>)(text));
  const at = (own: Map<string, number>, hours: number[]): number => {
    const w = newWorld();
    w.journal.set('bm_bearhunt1', 25);
    for (const h of hours) { w.globals.set('gamehour', h); frame(rolf, own, w); }
    return w.journal.get('bm_bearhunt1')!;
  };
  for (const night of [21.5, 23, 2, 5.9]) {
    const own = new Map<string, number>();
    assert.equal(at(own, [night, night + 0.05]), 25);
    assert.equal(own.get('rolftime'), 1);
    const again = new Map([...own].filter(([n]) => !dropped.includes(n))); // what the next page is given
    assert.equal(at(new Map(own), [10, 10.1]), 105, 'the player stayed: it is morning');
    assert.equal(at(new Map(again), [10, 10.1, 15]), 25, 'they were signed out when it came');
    assert.equal(at(again, [10, 22, 22.1, 7]), 105, 'and the next night counts again');
  }
});
