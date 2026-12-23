// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Goal B, docs/quest-audit/solo-matrix-fa9f1157.md: two journals a retail line writes at an index that has no entry of its
// own (MS_Bouncer_Galms 50, IC12_dinner_not 1). The game takes the number and shows no text, and the next line asks for it.
// The quest matrix cannot plan them (a plan's stages are the entries), so they are played here: the server must keep the
// number too, or Hession never pays the 1000 gold and Iulus Truptor asks for the brandy for ever.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, storySkip } from './storyreplay';

test('Galms Seles agrees to stop (MS_Bouncer_Galms 50, no text): Hession pays 1000 for both', { skip: storySkip() }, async () => {
  const r = await rig();
  try {
    const seles = r.ask('a', 'galms seles', 'game of shells', 'mournhold, the winged guar', 1);
    assert.equal(String(seles.info), '67064490254354737');
    r.apply('a', 'Journal MS_Bouncer 20', undefined, true);
    const before = r.ask('a', 'hession', 'all the problems out there', 'mournhold, the winged guar', 1);
    assert.notEqual(String(before.info), '2308555682290125724');
    r.apply('a', seles.result ?? '', 'galms seles');
    assert.equal(r.stage('a', 'ms_bouncer_galms'), 50, 'the server keeps the number');
    assert.equal(String(r.ask('a', 'hession', 'all the problems out there', 'mournhold, the winged guar', 1).info), '2308555682290125724');
  } finally { await r.close(); }
});

test('the brandy is given up (IC12_dinner_not 1, no text): Iulus Truptor gives a day to think', { skip: storySkip() }, async () => {
  const r = await rig(), CHAPELS = 'ebonheart, imperial chapels';
  try {
    r.apply('a', 'Journal IC12_dinner 1', undefined, true);
    const no = r.ask('a', 'iulus truptor', 'greeting', CHAPELS, 2);
    assert.equal(String(no.info), '2873611553262285022');
    r.apply('a', no.result ?? '', 'iulus truptor');
    assert.equal(r.stage('a', 'ic12_dinner_not'), 1, 'the server keeps the number');
    assert.equal(String(r.ask('a', 'iulus truptor', 'greeting', CHAPELS).info), '210281414633333066');
  } finally { await r.close(); }
});
