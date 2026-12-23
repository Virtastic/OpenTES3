// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 pass 204: THE FIRST HOURS OF A NEW PLAYER WITH A FRIEND ONE STEP BEHIND, A RELOAD AT EVERY STEP. Seyda Neen, Balmora, the
// first orders of three guilds and the first two for Caius (Arkngthand, the Andrano tomb), on the tables of the retail
// files. What is checked after every step: partyroute.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './esmfacts';
import { playRoute, type Route } from './partyroute';

const EVENING: Route = [
  ['ms_fargothring', [10, 100]], ['ms_lookout', [10, 20, 40, 100]], ['a1_1_findspymaster', [1, 2, 10, 14]],
  ['fg_rathunt', [10, 50, 100]], ['fg_egg_poachers', [1, 10, 100]], ['mg_bcshrooms', [10, 100]], ['mg_sabotage', [10, 100]],
  ['mg_flowers', [10, 100]], ['mg_stolenreport', [10, 100]], ['tg_diamonds', [10, 100]], ['tg_manorkey', [10, 30, 50, 100]],
  ['mv_banditvictim', [10, 20, 50, 100]], ['a1_1_findspymaster', [18]], ['a1_2_antabolisinformant', [1, 5, 7, 10, 15, 20]],
  ['a1_4_muzgobinformant', [1, 10, 12, 15, 20, 25]],
];

for (const classes of [false, true]) test(`the first hours, a friend one step behind, a reload at every step (script classes ${classes ? 'on' : 'off'})`, { skip: MW === undefined }, async (t) => {
  const { step, own } = await playRoute(t, EVENING, classes);
  assert.ok(own < step / 2, `${own} of ${step} steps had to be done by the friend as well`);
});
