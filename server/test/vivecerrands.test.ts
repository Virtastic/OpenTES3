// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 pass 205: VIVEC WITH A FRIEND ONE STEP BEHIND, A RELOAD AT EVERY STEP. The three informants (Addhiranirr, Huleeya, Mehra
// Milo), Zainsubani's gift, the errands the cantons give and Hassour, then the days after Caius left: Mehra Milo gone,
// the Ministry of Truth, Holamayan. On the tables of the retail files; what is checked after every step: partyroute.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './esmfacts';
import { playRoute, type Route } from './partyroute';

const VIVEC: Route = [
  ['a1_v_vivecinformants', [1]], ['town_vivec', [1, 5, 10, 15, 20, 25, 50]], ['a1_6_addhiranirrinformant', [5, 10, 15, 30, 60]],
  ['ms_jobashaabolitionist', [100]], ['a1_7huleeyainformant', [1, 2, 15, 18, 50]], ['ms_piernette', [10, 100]],
  ['ms_gold_kanet_flower', [1, 5, 100]], ['a1_10_mehramilo', [10, 20, 30, 40, 50]], ['a1_v_vivecinformants', [50]],
  ['ms_apologies', [1, 5, 10, 100]], ['ms_nuccius', [1, 100]], ['ms_vassirdidanat', [120]], ['ms_arenimtomb', [10, 100]],
  ['a1_11_zainsubaniinformant', [1, 20]], ['a1_11_zainsubanigift', [1]], ['a1_11_zainsubaniinformant', [31, 50]],
  ['tt_hassour', [10, 100]], ['ms_hannat', [1, 50, 60, 70]], ['a2_4_milocaiusgone', [5]],
  ['a2_4_milogone', [1, 10, 15, 20, 25, 30, 40, 50]], ['a2_4_milo_hola_go', [1]], ['a2_4_milogone_books', [1]],
];

for (const classes of [false, true]) test(`the errands of Vivec, a friend one step behind, a reload at every step (script classes ${classes ? 'on' : 'off'})`, { skip: MW === undefined }, async (t) => {
  const { step, own, handed } = await playRoute(t, VIVEC, classes);
  assert.ok(own < step / 2, `${own} of ${step} steps had to be done by the friend as well`);
  assert.equal(handed, 2, 'both friends hand their own book to Trebonius');
});
