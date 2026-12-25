// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 394): Sotha Sil's body (in_sotha_sil00, Sotha_SothaSil) writes TR_SothaSil 50
// and its own `state` 1 on activation; Almalexia's Sotha_Alma reads "in_sotha_sil00".state and
// stays disabled while it is 0. A friend party-credited 50 kept state 0: their Almalexia never
// appeared. phase-quests.json creditLocals now names such an activator's own local, so party
// credit mirrors the writer's write of it (finding 096's path).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore -- a plain .mjs tool, no types
import { activatorCreditLocals } from '../tools/scan-quests.mjs';

const BODY = `begin Sotha_SothaSil
short state
if ( OnActivate == 1 )
\tif ( state == 0 )
\t\tJournal TR_SothaSil 50
\t\tset state to 1
\tendif
endif
end`;
const ALMA = `begin Sotha_Alma
short state
if ( "in_sotha_sil00".state == 0 )
\tdisable
endif
end`;
const LONE = `begin lone_switch
short state
if ( OnActivate == 1 )
\tJournal x_lone 10
\tset state to 1
endif
end`;

test('finding 394: an activator stage local another script reads is credited with the stage', () => {
  const stages = {
    'tr_sothasil:50': { quest: 'tr_sothasil', index: 50, effects: [{ op: 'set', args: ['state', '1'], source: 'script:sotha_sothasil' }] },
    'x_lone:10': { quest: 'x_lone', index: 10, effects: [{ op: 'set', args: ['state', '1'], source: 'script:lone_switch' }] },
  };
  const scripts = new Map([['sotha_sothasil', BODY], ['sotha_alma', ALMA], ['lone_switch', LONE]]);
  const classes = {
    sotha_sothasil: { run: 'client', attachedTo: ['in_sotha_sil00'], analysis: { onActivate: true } },
    sotha_alma: { run: 'client', attachedTo: ['almalexia_warrior'], analysis: { onActivate: false } },
    lone_switch: { run: 'client', attachedTo: ['lone_switch_obj'], analysis: { onActivate: true } },
  };
  assert.equal(typeof activatorCreditLocals, 'function', 'scan-quests.mjs exports activatorCreditLocals');
  const out = activatorCreditLocals(stages, scripts, classes);
  assert.deepEqual(out, { tr_sothasil: { 50: ['state'] } }, 'only the local another script reads; a local nobody else reads is left alone');
});

// Finding 395: the credit copied any same-named local the writer set within 5 s. Sotha Sil's
// `state` is a common local name: a write of another object's `state` in that window leaked onto
// the friend. With placed refs the scanner names the object (`state@<refKey>`), and only that
// ref's write is mirrored.
test('finding 395: the activator credit names the clicked ref, not every same-named local', () => {
  const stages = { 'tr_sothasil:50': { quest: 'tr_sothasil', index: 50, effects: [{ op: 'set', args: ['state', '1'], source: 'script:sotha_sothasil' }] } };
  const scripts = new Map([['sotha_sothasil', BODY], ['sotha_alma', ALMA]]);
  const classes = {
    sotha_sothasil: { run: 'client', attachedTo: ['in_sotha_sil00'], analysis: { onActivate: true } },
    sotha_alma: { run: 'client', attachedTo: ['almalexia_warrior'], analysis: { onActivate: false } },
  };
  const placed = new Map([['c:4242:2', { id: 'in_sotha_sil00', cell: 'clockwork city, sotha sil' }], ['c:7:2', { id: 'other_thing', cell: 'x' }]]);
  assert.deepEqual(activatorCreditLocals(stages, scripts, classes, placed), { tr_sothasil: { 50: ['state@c:4242:2'] } });
});
