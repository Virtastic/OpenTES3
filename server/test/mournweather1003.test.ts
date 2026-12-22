// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1003: two friends set the weather machine of Bamz-Amschend to an ash storm. TR_WeathMachine sets the sky,
// MournWeather 7 and TR_ShowPower 95 in one block, on the engine of the one at the lever. The friend was credited with
// the stage and (finding 1000) the sky, not with MournWeather: Almalexia told them to go and make an ash storm, in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, storySkip } from './storyreplay';

const CHAPEL = 'mournhold temple: high chapel', THANKS = '11288317631552513275', NOT_YET = '3795552476455906';

test('finding 1003: the friend credited with the ash storm is thanked for it by Almalexia', { skip: storySkip() }, async () => {
  const r = await rig();
  try {
    for (const n of ['a', 'b']) r.apply(n, 'Journal TR_ShowPower 90', undefined, true);
    assert.equal(String(r.ask('b', 'almalexia', 'karstangz-bcharn', CHAPEL).info), NOT_YET, 'before the storm she sends them to the machine');
    r.apply('a', 'set MournWeather to 7\nJournal TR_ShowPower 95');
    assert.equal(r.stage('b', 'tr_showpower'), 95, 'the friend is credited');
    assert.equal(r.doc('b').globals?.mournweather, 7, 'with the number that says which sky it is');
    assert.equal(String(r.ask('b', 'almalexia', 'karstangz-bcharn', CHAPEL).info), THANKS);
    assert.deepEqual(r.tables.stageGlobals.get('tr_showpower:95'), { set: { mournweather: 7 }, add: {} });
    const others = [...r.tables.stageGlobals].filter(([k, v]: [string, { set: object }]) => 'mournweather' in v.set && k !== 'tr_showpower:95').map(([k]: [string, unknown]) => k);
    assert.deepEqual(others, [], 'no other stage carries it');
  } finally { await r.close(); }
});
