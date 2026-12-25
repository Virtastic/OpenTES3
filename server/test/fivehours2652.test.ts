// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2652 (OT3-3584): "Race Against the Clock" (CO_9). The five hours to bring Falco's report do not run while the player
// is signed out; those they play, rest and travel do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { asTheyLeftIt } from '../src/core/fivehours';
import { MW } from './esmfacts';
import { TestClient } from './helpers';
import { groupWorld, settle, until } from './partygroup';
import { frame, newWorld, parse, type World } from './scriptplay';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const near = (a: number | undefined, b: number, what: string): void => assert.ok(a !== undefined && Math.abs(a - b) < 1e-6, `${what}: ${a} instead of ${b}`);

test('finding 2652: at the login as much of the five hours has passed as when the script last looked', () => {
  const at = (starthour: number, currenthour: number, hour: number) => asTheyLeftIt({ initialized: 1, starthour, currenthour, timer: 120, carniusloc: 2 }, hour);
  near(at(14, 16, 23)['starthour'], 21, 'two hours, back in the evening');
  near(at(14, 16, 3)['starthour'], 25, 'back at night: the script counts 3 as 27');
  near(at(23, 27, 12)['starthour'], 8, 'four hours over midnight, back at noon');
  near(at(14, 0, 20)['starthour'], 20, 'taken a moment before: nothing has passed');
  assert.equal(at(14, 0, 20)['currenthour'], 0, 'and it still has not looked');
  for (const [first, then] of [[23, 12], [3, 9.5], [12, 23]] as const) { // two logins, the second before the page has filed a thing
    const once = asTheyLeftIt({ initialized: 1, starthour: 14, currenthour: 16 }, first), twice = asTheyLeftIt(once, then);
    near(twice['currenthour']! - twice['starthour']!, 2, `back at ${first}, again at ${then}`);
  }
  assert.deepEqual({ ...at(14, 16, 16) }, { initialized: 1, starthour: 14, currenthour: 16, timer: 120, carniusloc: 2 }, 'the same hour: nothing changes, and never anything else');
  for (const v of [{}, { initialized: 0, starthour: 14, currenthour: 16 }, { initialized: 2, starthour: 14, currenthour: 16 }, { initialized: 1 }] as Record<string, number>[]) assert.deepEqual(asTheyLeftIt(v, 5), v, 'not begun, or over');
});

test('finding 2652, on the server: the page is told the start by its own clock, rests counted', async (t) => {
  const w = await groupWorld(t, { rules: { timeSkip: 'anyone' } });
  const a = await w.join('Avis');
  a.c.sendEvent('ChargenComplete', {});
  a.c.sendEvent('GlobalScriptsUpdate', { started: ['ColonyReportTimer', 'Sleepers'] });
  await until(() => w.server.playerStore.getCached(a.charId)?.scripts?.includes('colonyreporttimer') === true, 'the script is known');
  const hour = (more: number): number => { const h = (w.server.api.world.time().gameHour + more) % 24; return h < 10 ? h + 24 : h; };
  const now = hour(0);
  a.c.sendEvent('GlobalScriptVars', { id: 'ColonyReportTimer', vars: { initialized: 1, starthour: now - 2, currenthour: now, timer: 200 } });
  a.c.sendEvent('GlobalScriptVars', { id: 'Sleepers', vars: { starthour: 7, initialized: 1, currenthour: 12 } });
  await settle();
  const relog = async (): Promise<Record<string, Record<string, number>>> => {
    a.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'signed out');
    w.server.api.world.advanceTime(31); // a day and seven hours
    a.c = await TestClient.connect(w.server.port);
    t.after(() => a.c.close());
    await a.c.joinExisting('Avis');
    return ((await a.c.waitEvent('GlobalScriptsSync')).value as { vars: Record<string, Record<string, number>> }).vars;
  };
  const back = await relog();
  near(back['colonyreporttimer']!['starthour'], hour(0) - 2, 'two hours have passed');
  // The page files what differs from what it was told (diffScriptVars): the hour and the seconds, never the start.
  const file = async (timer: number): Promise<void> => {
    a.c.sendEvent('GlobalScriptVars', { id: 'ColonyReportTimer', vars: { currenthour: hour(0), timer } });
    await until(() => w.server.playerStore.getCached(a.charId)?.scriptVars?.['colonyreporttimer']?.['timer'] === timer, 'filed');
  };
  await file(210);
  const again = (await relog())['colonyreporttimer']!;
  near(again['starthour'], hour(0) - 2, 'the second login: still two hours');
  near((await relog())['colonyreporttimer']!['starthour'], hour(0) - 2, 'the third, after a page that was gone before its first look');
  await file(220);
  assert.equal(back['colonyreporttimer']!['timer'], 200);
  assert.deepEqual(back['sleepers'], { starthour: 7, initialized: 1, currenthour: 12 }, 'no other script\'s number is touched');
  // Their own clock is ahead by what they rested.
  a.c.sendEvent('WorldTimeRequest', { advanceHours: 3, reason: 'rest' });
  await a.c.waitEvent('TimeOffset');
  near((await relog())['colonyreporttimer']!['starthour'], hour(3) - 2, 'by their clock, not the world\'s');
});

test('finding 2652, the game\'s own script: signed out for any time, the report still has its five hours, and no more', { skip: MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files' }, () => {
  const s = parse('colonyreporttimer', (sq.load as (f: string[]) => { scripts: Map<string, string> })(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f))).scripts.get('colonyreporttimer')!);
  const play = (w: World, own: Map<string, number>, from: number, hours: number): number => {
    for (let h = 0; h <= hours + 1e-9; h += 0.1) { w.globals.set('gamehour', (from + h) % 24); frame(s, own, w); }
    return w.journal.get('co_9')!;
  };
  const begin = (): [World, Map<string, number>] => { const w = newWorld(); w.dt = 0.1; w.journal.set('co_9', 10); return [w, new Map()]; };
  let lost = 0;
  for (const back of [0.5, 3, 11, 13, 17.5, 19.2, 23]) {
    const [w, own] = begin();
    assert.equal(play(w, own, 14, 2), 10, 'two hours on the road');
    const as = new Map(own);
    lost += Number(play({ ...w, journal: new Map(w.journal), globals: new Map(w.globals) }, as, back, 0) === 100);
    const vars = asTheyLeftIt(Object.fromEntries(own), back), next = new Map(Object.entries(vars));
    if (back + 3.3 < 24 && !(back < 10 && back + 3.3 >= 10)) { // (the script itself loses count at ten in the morning)
      assert.equal(play(w, next, back, 2.7), 10, `back at ${back}: nearly three more`);
      assert.equal(play(w, next, back + 2.8, 0.5), 100, `back at ${back}: and then it is over`);
    } else assert.equal(play(w, next, back, 0.2), 10, `back at ${back}`);
  }
  assert.ok(lost >= 3, `without it the first frame ends it: ${lost}`);
});
